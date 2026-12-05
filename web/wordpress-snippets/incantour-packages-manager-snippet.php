<?php
/**
 * Plugin Name: IncanTour - Packages Manager & Direct Stripe Booking
 * Description: Estende il Custom Post Type "tour_package" con tassonomia Località (multi), struttura offerta con sezioni condizionali a flag, carosello media, mappa, disponibilità temporale, servizi aggiuntivi/correlati, CPT Prenotazioni Tour e checkout Stripe REST API.
 * Version: 1.0.0
 * Author: IncanTour Tech
 *
 * ISTRUZIONI PER L'USO IN WORDPRESS:
 * 1. Nel pannello di WordPress vai su "Snippet" -> "Aggiungi nuovo" (plugin Code Snippets).
 * 2. Incolla l'intero contenuto di questo file nello snippet.
 * 3. Seleziona "Esegui lo snippet ovunque" (Run snippet everywhere).
 * 4. Fai clic su "Salva modifiche e attiva".
 * 5. Vai su "Prenotazioni Tour" -> "Impostazioni Stripe" per inserire Publishable Key e Secret Key di Stripe.
 * 6. Apri qualsiasi pacchetto in "Tour Packages" per compilare i campi base e spuntare solo le sezioni opzionali da mostrare sul sito.
 */

if (!defined('ABSPATH')) {
    exit;
}

/* ==========================================================================
   0. CORS HELPER PER FRONTEND STATICO (incantour.it / localhost)
   ========================================================================== */
add_action('rest_api_init', function() {
    add_filter('rest_pre_serve_request', function($served, $result, $request, $server) {
        $route = $request->get_route();
        if (
            strpos($route, '/tourism/v1/') === 0 ||
            strpos($route, '/incantour/v1/') === 0
        ) {
            $origin = isset($_SERVER['HTTP_ORIGIN']) ? sanitize_text_field(wp_unslash($_SERVER['HTTP_ORIGIN'])) : '';
            $allowed = array(
                'https://incantour.it',
                'https://www.incantour.it',
                'https://staging.incantour.it',
                'http://localhost:3000',
                'http://localhost:4173',
            );
            if ($origin && in_array($origin, $allowed, true)) {
                header('Access-Control-Allow-Origin: ' . $origin);
                header('Vary: Origin');
            } else {
                header('Access-Control-Allow-Origin: *');
            }
            header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
            header('Access-Control-Allow-Headers: Content-Type, Accept, Authorization');
        }
        return $served;
    }, 15, 4);
});

/* ==========================================================================
   1. TASSONOMIA MULTI-LOCALITÀ "tour_location" SU "tour_package"
   ========================================================================== */
add_action('init', function() {
    $labels = array(
        'name'              => _x('Località', 'taxonomy general name', 'incantour'),
        'singular_name'     => _x('Località', 'taxonomy singular name', 'incantour'),
        'search_items'      => __('Cerca Località', 'incantour'),
        'all_items'         => __('Tutte le Località', 'incantour'),
        'parent_item'       => __('Area / Regione Genitore', 'incantour'),
        'parent_item_colon' => __('Area / Regione Genitore:', 'incantour'),
        'edit_item'         => __('Modifica Località', 'incantour'),
        'update_item'       => __('Aggiorna Località', 'incantour'),
        'add_new_item'      => __('Aggiungi Nuova Località', 'incantour'),
        'new_item_name'     => __('Nome Nuova Località', 'incantour'),
        'menu_name'         => __('Località', 'incantour'),
    );

    register_taxonomy('tour_location', array('tour_package'), array(
        'hierarchical'      => true,
        'labels'            => $labels,
        'show_ui'           => true,
        'show_admin_column' => true,
        'query_var'         => true,
        'show_in_rest'      => true,
        'rest_base'         => 'tour_location',
        'rewrite'           => array('slug' => 'localita-tour'),
    ));
}, 20);

/* ==========================================================================
   2. COSTANTI & HELPER NORMALIZZAZIONE PACCHETTO
   ========================================================================== */
function incantour_get_available_languages() {
    return array(
        'Italiano'   => 'Italiano (IT)',
        'Inglese'    => 'Inglese (EN)',
        'Spagnolo'   => 'Spagnolo (ES)',
        'Francese'   => 'Francese (FR)',
        'Tedesco'    => 'Tedesco (DE)',
        'Portoghese' => 'Portoghese (PT)',
    );
}

function incantour_evaluate_package_availability($status, $valid_from, $valid_to, $today = '') {
    $today = $today ?: current_time('Y-m-d');
    $status = in_array($status, array('auto', 'open', 'closed'), true) ? $status : 'auto';

    if ($status === 'closed') {
        return array('is_open' => false, 'reason' => 'closed');
    }
    if ($status === 'open') {
        return array('is_open' => true, 'reason' => 'open');
    }

    if (!empty($valid_from) && $today < $valid_from) {
        return array('is_open' => false, 'reason' => 'not_yet_started');
    }
    if (!empty($valid_to) && $today > $valid_to) {
        return array('is_open' => false, 'reason' => 'expired');
    }

    return array('is_open' => true, 'reason' => !empty($valid_from) || !empty($valid_to) ? 'in_period' : 'open');
}

function incantour_clean_string_list($raw) {
    if (!is_array($raw)) {
        if (is_string($raw) && trim($raw) !== '') {
            $raw = preg_split('/\r\n|\r|\n/', $raw);
        } else {
            return array();
        }
    }
    $clean = array();
    foreach ($raw as $item) {
        $val = trim((string) $item);
        if ($val !== '') {
            $clean[] = $val;
        }
    }
    return array_slice($clean, 0, 10);
}

function incantour_build_tour_offer_config($post_id) {
    $get = function($key, $default = '') use ($post_id) {
        $val = get_post_meta($post_id, $key, true);
        return ($val !== '' && $val !== false && $val !== null) ? $val : $default;
    };

    $subtitle            = (string) $get('_incan_subtitle', '');
    $duration_hours_raw  = $get('_incan_duration_hours', '');
    $duration_hours      = is_numeric($duration_hours_raw) ? floatval($duration_hours_raw) : null;
    $schedule_label      = (string) $get('_incan_schedule_label', '');
    $offer_status        = (string) $get('_incan_offer_status', 'auto');
    $valid_from          = (string) $get('_incan_valid_from', '');
    $valid_to            = (string) $get('_incan_valid_to', '');
    $short_description   = (string) $get('_incan_short_description', '');
    $program_raw         = (string) $get('_incan_program', '');
    $program             = $program_raw !== '' ? wp_kses_post(wpautop($program_raw)) : '';

    $languages = $get('_incan_languages', array());
    if (!is_array($languages)) {
        $languages = array_filter(array_map('trim', explode(',', (string) $languages)));
    }

    // Tassonomia tour_location + fallback campo ACF legacy Location
    $locations = array();
    $terms = wp_get_post_terms($post_id, 'tour_location');
    if (!is_wp_error($terms) && !empty($terms)) {
        foreach ($terms as $t) {
            $locations[] = $t->name;
        }
    }
    $legacy_loc = trim((string) get_post_meta($post_id, 'Location', true));
    if (empty($locations) && $legacy_loc !== '') {
        foreach (explode(',', $legacy_loc) as $part) {
            $clean = trim($part);
            if ($clean !== '' && !in_array($clean, $locations, true)) {
                $locations[] = $clean;
            }
        }
    }

    // Flag condizionali (default false/0 se mai salvati)
    $enable_participants = (bool) intval($get('_incan_enable_participants', 0));
    $min_participants    = max(1, intval($get('_incan_min_participants', 1)));
    $max_participants    = max($min_participants, intval($get('_incan_max_participants', 10)));

    $enable_difficulty   = (bool) intval($get('_incan_enable_difficulty', 0));
    $difficulty          = min(5, max(1, intval($get('_incan_difficulty', 3))));

    $enable_gallery      = (bool) intval($get('_incan_enable_gallery', 0));
    $gallery_ids_raw     = $get('_incan_gallery_ids', array());
    if (!is_array($gallery_ids_raw)) {
        $gallery_ids_raw = array_filter(array_map('intval', explode(',', (string) $gallery_ids_raw)));
    }
    $gallery = array();
    if ($enable_gallery && !empty($gallery_ids_raw)) {
        foreach ($gallery_ids_raw as $img_id) {
            $img_id = intval($img_id);
            if ($img_id <= 0) continue;
            $url = wp_get_attachment_image_url($img_id, 'large');
            if (!$url) {
                $url = wp_get_attachment_url($img_id);
            }
            if ($url) {
                $alt = get_post_meta($img_id, '_wp_attachment_image_alt', true);
                $gallery[] = array(
                    'id'  => $img_id,
                    'url' => $url,
                    'alt' => $alt ? (string) $alt : get_the_title($post_id),
                );
            }
        }
    }

    $enable_map   = (bool) intval($get('_incan_enable_map', 0));
    $map_address  = (string) $get('_incan_map_address', '');
    $map_lat_raw  = $get('_incan_map_lat', '');
    $map_lng_raw  = $get('_incan_map_lng', '');
    $map_lat      = $map_lat_raw !== '' && is_numeric($map_lat_raw) ? floatval($map_lat_raw) : null;
    $map_lng      = $map_lng_raw !== '' && is_numeric($map_lng_raw) ? floatval($map_lng_raw) : null;

    $enable_included     = (bool) intval($get('_incan_enable_included', 0));
    $included            = incantour_clean_string_list($get('_incan_included_items', array()));

    $enable_not_included = (bool) intval($get('_incan_enable_not_included', 0));
    $not_included        = incantour_clean_string_list($get('_incan_not_included_items', array()));

    $enable_guidelines   = (bool) intval($get('_incan_enable_guidelines', 0));
    $guidelines_raw      = $get('_incan_guideline_items', array());
    $guidelines          = array();
    if (is_array($guidelines_raw)) {
        foreach ($guidelines_raw as $row) {
            if (is_array($row)) {
                $t = trim((string) ($row['title'] ?? ''));
                $txt = trim((string) ($row['text'] ?? ''));
                if ($t !== '' || $txt !== '') {
                    $guidelines[] = array('title' => $t, 'text' => $txt);
                }
            } elseif (is_string($row) && trim($row) !== '') {
                $guidelines[] = array('title' => '', 'text' => trim($row));
            }
        }
    }

    $enable_extras       = (bool) intval($get('_incan_enable_extras', 0));
    $extras_raw          = $get('_incan_extra_services', array());
    $extra_services      = array();
    if (is_array($extras_raw)) {
        foreach ($extras_raw as $idx => $srv) {
            if (!is_array($srv)) continue;
            $s_title = trim((string) ($srv['title'] ?? ''));
            if ($s_title === '') continue;
            $s_desc  = trim((string) ($srv['description'] ?? ''));
            $s_price = isset($srv['price']) && is_numeric($srv['price']) ? max(0, floatval($srv['price'])) : 0;
            $extra_services[] = array(
                'id'          => sanitize_key($srv['id'] ?? ('extra_' . $post_id . '_' . $idx)),
                'title'       => $s_title,
                'description' => $s_desc,
                'price'       => $s_price,
            );
        }
    }

    $related_ids_raw = $get('_incan_related_tour_ids', array());
    $related_tour_ids = is_array($related_ids_raw)
        ? array_values(array_filter(array_map('intval', $related_ids_raw)))
        : array();

    $availability = incantour_evaluate_package_availability($offer_status, $valid_from, $valid_to);

    return array(
        'subtitle'            => $subtitle,
        'locations'           => $locations,
        'enable_participants' => $enable_participants,
        'min_participants'    => $min_participants,
        'max_participants'    => $max_participants,
        'enable_difficulty'   => $enable_difficulty,
        'difficulty'          => $difficulty,
        'duration_hours'      => $duration_hours,
        'offer_status'        => in_array($offer_status, array('auto', 'open', 'closed'), true) ? $offer_status : 'auto',
        'valid_from'          => $valid_from,
        'valid_to'            => $valid_to,
        'schedule_label'      => $schedule_label,
        'languages'           => array_values($languages),
        'short_description'   => $short_description,
        'enable_gallery'      => $enable_gallery,
        'gallery'             => $gallery,
        'program'             => $program,
        'enable_map'          => $enable_map,
        'map_address'         => $map_address,
        'map_lat'             => $map_lat,
        'map_lng'             => $map_lng,
        'enable_included'     => $enable_included,
        'included'            => $enable_included ? $included : array(),
        'enable_not_included' => $enable_not_included,
        'not_included'        => $enable_not_included ? $not_included : array(),
        'enable_guidelines'   => $enable_guidelines,
        'guidelines'          => $enable_guidelines ? $guidelines : array(),
        'enable_extras'       => $enable_extras,
        'extra_services'      => $enable_extras ? $extra_services : array(),
        'related_tour_ids'    => $enable_extras ? $related_tour_ids : array(),
        'is_currently_open'   => $availability['is_open'],
        'availability_reason' => $availability['reason'],
    );
}

/* ==========================================================================
   3. META BOX "STRUTTURA OFFERTA & CAMPI CONDIZIONALI" IN WP ADMIN
   ========================================================================== */
add_action('add_meta_boxes', function() {
    add_meta_box(
        'incantour_package_structure_box',
        'Struttura Offerta & Campi Condizionali (Packages Manager)',
        'incantour_render_package_structure_meta_box',
        'tour_package',
        'normal',
        'high'
    );
});

add_action('admin_enqueue_scripts', function($hook) {
    if (!in_array($hook, array('post.php', 'post-new.php'), true)) {
        return;
    }
    global $post;
    if ($post && $post->post_type === 'tour_package') {
        wp_enqueue_media();
    }
});

function incantour_render_package_structure_meta_box($post) {
    wp_nonce_field('incantour_save_package_structure', 'incantour_package_nonce');

    $cfg = incantour_build_tour_offer_config($post->ID);
    $all_langs = incantour_get_available_languages();
    $short_desc = $cfg['short_description'] ?: (string) get_post_meta($post->ID, 'description', true);
    $program_raw = (string) get_post_meta($post->ID, '_incan_program', true);

    $other_tours = get_posts(array(
        'post_type'      => 'tour_package',
        'posts_per_page' => 100,
        'post__not_in'   => array($post->ID),
        'post_status'    => array('publish', 'draft'),
        'orderby'        => 'title',
        'order'          => 'ASC',
    ));
    ?>
    <style>
        .incan-pm-wrap { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1e293b; }
        .incan-pm-banner { background: linear-gradient(135deg, #1b5e5f 0%, #0f4142 100%); color: #fff; padding: 14px 18px; border-radius: 8px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; }
        .incan-pm-banner h3 { margin: 0; color: #fff; font-size: 16px; }
        .incan-pm-banner small { color: #fde68a; display: block; margin-top: 2px; }
        .incan-pm-card { background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; margin-bottom: 14px; overflow: hidden; }
        .incan-pm-card-head { background: #f8fafc; padding: 12px 16px; border-bottom: 1px solid #e2e8f0; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
        .incan-pm-card-head strong { font-size: 14px; color: #1b5e5f; }
        .incan-pm-toggle { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; font-size: 13px; color: #b45309; background: #fef3c7; padding: 6px 12px; border-radius: 999px; cursor: pointer; border: 1px solid #fcd34d; }
        .incan-pm-card-body { padding: 16px; }
        .incan-pm-grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; }
        .incan-pm-grid-3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 14px; }
        .incan-pm-field label { display: block; font-weight: 600; font-size: 12px; text-transform: uppercase; color: #475569; margin-bottom: 5px; }
        .incan-pm-field input[type="text"],
        .incan-pm-field input[type="number"],
        .incan-pm-field input[type="date"],
        .incan-pm-field select,
        .incan-pm-field textarea { width: 100%; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 6px; box-sizing: border-box; }
        .incan-pm-row { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
        .incan-pm-row input[type="text"] { flex: 1; padding: 6px 10px; border: 1px solid #cbd5e1; border-radius: 6px; }
        .incan-pm-gallery-grid { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
        .incan-pm-thumb { position: relative; width: 110px; border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; background: #f1f5f9; }
        .incan-pm-thumb img { width: 100%; height: 80px; object-fit: cover; display: block; }
        .incan-pm-thumb-actions { display: flex; justify-content: space-between; padding: 3px 5px; background: #fff; font-size: 11px; }
        .incan-pm-hint { font-size: 12px; color: #64748b; margin-top: 4px; }
        .incan-pm-stars { display: inline-flex; gap: 4px; align-items: center; }
        .incan-pm-star-btn { background: none; border: none; cursor: pointer; font-size: 22px; padding: 0 2px; color: #cbd5e1; }
        .incan-pm-star-btn.active { color: #e6a532; }
        .incan-lang-grid { display: flex; flex-wrap: wrap; gap: 10px; }
        .incan-lang-pill { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 13px; }
    </style>

    <div class="incan-pm-wrap">
        <div class="incan-pm-banner">
            <div>
                <h3>Gestione Struttura Offerta IncanTour</h3>
                <small>Compila i campi base e spunta le caselle delle sole sezioni opzionali che vuoi mostrare sul sito (Località multiple nella colonna destra).</small>
            </div>
            <div>
                <?php if ($cfg['is_currently_open']): ?>
                    <span style="background:#10b981;color:#fff;padding:5px 12px;border-radius:999px;font-weight:700;font-size:12px;">OFFERTA ATTIVA</span>
                <?php else: ?>
                    <span style="background:#ef4444;color:#fff;padding:5px 12px;border-radius:999px;font-weight:700;font-size:12px;">OFFERTA CHIUSA / FUORI PERIODO</span>
                <?php endif; ?>
            </div>
        </div>

        <!-- 1. CAMPI BASE (SEMPRE VISIBILI) -->
        <div class="incan-pm-card">
            <div class="incan-pm-card-head">
                <strong>1. Informazioni Generali, Durata, Validità &amp; Lingue (Campi Principali)</strong>
            </div>
            <div class="incan-pm-card-body">
                <div class="incan-pm-grid-2" style="margin-bottom:14px;">
                    <div class="incan-pm-field">
                        <label for="incan_subtitle">Sottotitolo dell'offerta</label>
                        <input type="text" id="incan_subtitle" name="_incan_subtitle" value="<?php echo esc_attr($cfg['subtitle']); ?>" placeholder="Es. Un Viaggio Equestre tra Storia e Gusto" />
                    </div>
                    <div class="incan-pm-field">
                        <label for="incan_schedule_label">Quando / Frequenza (opzionale)</label>
                        <input type="text" id="incan_schedule_label" name="_incan_schedule_label" value="<?php echo esc_attr($cfg['schedule_label']); ?>" placeholder="Es. Tutti i giorni / Weekend / Su prenotazione" />
                    </div>
                </div>

                <div class="incan-pm-grid-3" style="margin-bottom:14px;">
                    <div class="incan-pm-field">
                        <label for="incan_duration_hours">Durata dell'evento (valore numerico ore)</label>
                        <input type="number" step="0.5" min="0" id="incan_duration_hours" name="_incan_duration_hours" value="<?php echo esc_attr($cfg['duration_hours'] !== null ? (string) $cfg['duration_hours'] : ''); ?>" placeholder="Es. 3.5" />
                        <div class="incan-pm-hint">Inserisci numero ore (es. 3.5 = 3 Ore e mezza).</div>
                    </div>
                    <div class="incan-pm-field">
                        <label for="incan_offer_status">Stato Offerta (Apri / Chiudi)</label>
                        <select id="incan_offer_status" name="_incan_offer_status">
                            <option value="auto" <?php selected($cfg['offer_status'], 'auto'); ?>>Automatico (in base al periodo Dal - Al)</option>
                            <option value="open" <?php selected($cfg['offer_status'], 'open'); ?>>Sempre Aperta (prenotabile)</option>
                            <option value="closed" <?php selected($cfg['offer_status'], 'closed'); ?>>Chiusa / Non disponibile (prenotazioni bloccate)</option>
                        </select>
                    </div>
                    <div class="incan-pm-field">
                        <label>Periodo di attivabilità (Dal - Al)</label>
                        <div style="display:flex;gap:6px;">
                            <input type="date" name="_incan_valid_from" value="<?php echo esc_attr($cfg['valid_from']); ?>" title="Valido dal" />
                            <input type="date" name="_incan_valid_to" value="<?php echo esc_attr($cfg['valid_to']); ?>" title="Valido al" />
                        </div>
                    </div>
                </div>

                <div class="incan-pm-field" style="margin-bottom:14px;">
                    <label>Lingue in cui viene attivata l'offerta (scelta multipla)</label>
                    <div class="incan-lang-grid">
                        <?php foreach ($all_langs as $lang_val => $lang_label): ?>
                            <label class="incan-lang-pill" style="text-transform:none;font-weight:500;margin:0;cursor:pointer;">
                                <input type="checkbox" name="_incan_languages[]" value="<?php echo esc_attr($lang_val); ?>" <?php checked(in_array($lang_val, $cfg['languages'], true)); ?> />
                                <span><?php echo esc_html($lang_label); ?></span>
                            </label>
                        <?php endforeach; ?>
                    </div>
                </div>

                <div class="incan-pm-field" style="margin-bottom:14px;">
                    <label for="incan_short_description">
                        Breve descrizione (panoramica rapida - max 300 caratteri)
                        <span id="incan-short-desc-counter" style="float:right;color:#1b5e5f;font-weight:700;">0 / 300</span>
                    </label>
                    <textarea id="incan_short_description" name="_incan_short_description" rows="3" maxlength="300" placeholder="Offri al cliente una panoramica rapida senza collegamenti a siti esterni (max 300 caratteri)..."><?php echo esc_textarea($short_desc); ?></textarea>
                </div>

                <div class="incan-pm-field">
                    <label>Programma dell'offerta (testo libero dettagliato)</label>
                    <div class="incan-pm-hint" style="margin-bottom:6px;">Descrivi in modo oggettivo tutti i dettagli del programma evitando collegamenti esterni. Se vuoto, il sito userà il contenuto standard del post.</div>
                    <?php
                    wp_editor($program_raw, 'incan_program_editor', array(
                        'textarea_name' => '_incan_program',
                        'textarea_rows' => 8,
                        'media_buttons' => false,
                        'teeny'         => false,
                    ));
                    ?>
                </div>
            </div>
        </div>

        <!-- 2. NUMERO PARTECIPANTI (CONDIZIONALE A FLAG) -->
        <div class="incan-pm-card">
            <div class="incan-pm-card-head">
                <strong>2. Numero Partecipanti per Evento (Min - Max)</strong>
                <label class="incan-pm-toggle">
                    <input type="checkbox" class="incan-flag-toggle" data-target="#incan-sec-participants" name="_incan_enable_participants" value="1" <?php checked($cfg['enable_participants']); ?> />
                    <span>Mostra campo sull'offerta</span>
                </label>
            </div>
            <div class="incan-pm-card-body" id="incan-sec-participants" style="<?php echo $cfg['enable_participants'] ? '' : 'display:none;'; ?>">
                <div class="incan-pm-grid-2">
                    <div class="incan-pm-field">
                        <label for="incan_min_participants">Numero Minimo Partecipanti</label>
                        <input type="number" min="1" max="100" id="incan_min_participants" name="_incan_min_participants" value="<?php echo esc_attr((string) $cfg['min_participants']); ?>" />
                    </div>
                    <div class="incan-pm-field">
                        <label for="incan_max_participants">Numero Massimo Partecipanti</label>
                        <input type="number" min="1" max="200" id="incan_max_participants" name="_incan_max_participants" value="<?php echo esc_attr((string) $cfg['max_participants']); ?>" />
                    </div>
                </div>
            </div>
        </div>

        <!-- 3. DIFFICOLTÀ 1-5 STELLE (CONDIZIONALE A FLAG) -->
        <div class="incan-pm-card">
            <div class="incan-pm-card-head">
                <strong>3. Difficoltà (da 1 a 5 stelle)</strong>
                <label class="incan-pm-toggle">
                    <input type="checkbox" class="incan-flag-toggle" data-target="#incan-sec-difficulty" name="_incan_enable_difficulty" value="1" <?php checked($cfg['enable_difficulty']); ?> />
                    <span>Mostra difficoltà sull'offerta</span>
                </label>
            </div>
            <div class="incan-pm-card-body" id="incan-sec-difficulty" style="<?php echo $cfg['enable_difficulty'] ? '' : 'display:none;'; ?>">
                <div class="incan-pm-field">
                    <label>Livello di Difficoltà (1 = Molto Facile, 5 = Impegnativo)</label>
                    <input type="hidden" id="incan_difficulty_val" name="_incan_difficulty" value="<?php echo esc_attr((string) $cfg['difficulty']); ?>" />
                    <div class="incan-pm-stars" id="incan-difficulty-stars">
                        <?php for ($s = 1; $s <= 5; $s++): ?>
                            <button type="button" class="incan-pm-star-btn <?php echo $s <= $cfg['difficulty'] ? 'active' : ''; ?>" data-star="<?php echo $s; ?>">&#9733;</button>
                        <?php endfor; ?>
                        <span id="incan-difficulty-label" style="margin-left:8px;font-weight:700;color:#1b5e5f;"><?php echo esc_html($cfg['difficulty'] . ' / 5'); ?></span>
                    </div>
                </div>
            </div>
        </div>

        <!-- 4. CAROSELLO FOTO (CONDIZIONALE A FLAG) -->
        <div class="incan-pm-card">
            <div class="incan-pm-card-head">
                <strong>4. Foto Carosello</strong>
                <label class="incan-pm-toggle">
                    <input type="checkbox" class="incan-flag-toggle" data-target="#incan-sec-gallery" name="_incan_enable_gallery" value="1" <?php checked($cfg['enable_gallery']); ?> />
                    <span>Mostra carosello foto</span>
                </label>
            </div>
            <div class="incan-pm-card-body" id="incan-sec-gallery" style="<?php echo $cfg['enable_gallery'] ? '' : 'display:none;'; ?>">
                <input type="hidden" id="incan_gallery_ids" name="_incan_gallery_ids" value="<?php echo esc_attr(implode(',', wp_list_pluck($cfg['gallery'], 'id'))); ?>" />
                <div class="incan-pm-gallery-grid" id="incan-gallery-preview">
                    <?php foreach ($cfg['gallery'] as $img): ?>
                        <div class="incan-pm-thumb" data-id="<?php echo esc_attr((string) $img['id']); ?>">
                            <img src="<?php echo esc_url($img['url']); ?>" alt="" />
                            <div class="incan-pm-thumb-actions">
                                <button type="button" class="button-link incan-gallery-remove" style="color:#dc2626;text-decoration:none;">Rimuovi</button>
                            </div>
                        </div>
                    <?php endforeach; ?>
                </div>
                <button type="button" class="button button-secondary" id="incan-gallery-add-btn">Aggiungi Foto dal Media Library</button>
                <div class="incan-pm-hint">Le foto appariranno nel carosello a 2 colonne nella pagina del pacchetto (e apribili a tutto schermo).</div>
            </div>
        </div>

        <!-- 5. LOCATION E MAPPA GOOGLE (CONDIZIONALE A FLAG) -->
        <div class="incan-pm-card">
            <div class="incan-pm-card-head">
                <strong>5. Location / Luogo dell'Experience con Mappa Google</strong>
                <label class="incan-pm-toggle">
                    <input type="checkbox" class="incan-flag-toggle" data-target="#incan-sec-map" name="_incan_enable_map" value="1" <?php checked($cfg['enable_map']); ?> />
                    <span>Mostra mappa posizione esatta</span>
                </label>
            </div>
            <div class="incan-pm-card-body" id="incan-sec-map" style="<?php echo $cfg['enable_map'] ? '' : 'display:none;'; ?>">
                <div class="incan-pm-field" style="margin-bottom:10px;">
                    <label for="incan_map_address">Indirizzo / Luogo esatto (per Google Maps)</label>
                    <div style="display:flex;gap:8px;">
                        <input type="text" id="incan_map_address" name="_incan_map_address" value="<?php echo esc_attr($cfg['map_address']); ?>" placeholder="Es. Via Roma 10, Forio, Ischia NA" style="flex:1;" />
                        <button type="button" class="button" id="incan-geocode-btn">Trova Coordinate</button>
                    </div>
                    <div class="incan-pm-hint" id="incan-geocode-msg">Puoi cercare l'indirizzo per compilare automaticamente Latitudine e Longitudine, oppure inserirle manualmente.</div>
                </div>
                <div class="incan-pm-grid-2">
                    <div class="incan-pm-field">
                        <label for="incan_map_lat">Latitudine</label>
                        <input type="text" id="incan_map_lat" name="_incan_map_lat" value="<?php echo esc_attr($cfg['map_lat'] !== null ? (string) $cfg['map_lat'] : ''); ?>" placeholder="40.7392" />
                    </div>
                    <div class="incan-pm-field">
                        <label for="incan_map_lng">Longitudine</label>
                        <input type="text" id="incan_map_lng" name="_incan_map_lng" value="<?php echo esc_attr($cfg['map_lng'] !== null ? (string) $cfg['map_lng'] : ''); ?>" placeholder="13.8610" />
                    </div>
                </div>
            </div>
        </div>

        <!-- 6. COSA È INCLUSO (CONDIZIONALE A FLAG, FINO A 10 RIGHE) -->
        <?php incantour_render_repeater_card(
            '6. L\'experience / il Tour include (fino a 10 righe)',
            '_incan_enable_included',
            $cfg['enable_included'],
            'incan-sec-included',
            '_incan_included_items',
            $cfg['included'],
            'Es. Passeggiata a cavallo con guida esperta'
        ); ?>

        <!-- 7. COSA NON È INCLUSO (CONDIZIONALE A FLAG, FINO A 10 RIGHE) -->
        <?php incantour_render_repeater_card(
            '7. L\'experience / il Tour NON include (fino a 10 righe)',
            '_incan_enable_not_included',
            $cfg['enable_not_included'],
            'incan-sec-not-included',
            '_incan_not_included_items',
            $cfg['not_included'],
            'Es. Transfer da/per hotel salvo ove specificato'
        ); ?>

        <!-- 8. LINEE GUIDA E CONSIGLI DI VIAGGIO (CONDIZIONALE A FLAG, FINO A 10 RIGHE) -->
        <div class="incan-pm-card">
            <div class="incan-pm-card-head">
                <strong>8. Linee guida e consigli di viaggio (fino a 10 righe)</strong>
                <label class="incan-pm-toggle">
                    <input type="checkbox" class="incan-flag-toggle" data-target="#incan-sec-guidelines" name="_incan_enable_guidelines" value="1" <?php checked($cfg['enable_guidelines']); ?> />
                    <span>Mostra linee guida</span>
                </label>
            </div>
            <div class="incan-pm-card-body" id="incan-sec-guidelines" style="<?php echo $cfg['enable_guidelines'] ? '' : 'display:none;'; ?>">
                <div id="incan-guidelines-list">
                    <?php
                    $g_rows = !empty($cfg['guidelines']) ? $cfg['guidelines'] : array(array('title' => '', 'text' => ''));
                    foreach ($g_rows as $g): ?>
                        <div class="incan-pm-row incan-guideline-row">
                            <input type="text" name="_incan_guideline_titles[]" value="<?php echo esc_attr($g['title']); ?>" placeholder="Titolo (es. Abbigliamento)" style="max-width:220px;" />
                            <input type="text" name="_incan_guideline_texts[]" value="<?php echo esc_attr($g['text']); ?>" placeholder="Dettaglio (es. Si raccomanda di indossare scarpe chiuse...)" />
                            <button type="button" class="button incan-remove-row">Rimuovi</button>
                        </div>
                    <?php endforeach; ?>
                </div>
                <button type="button" class="button" id="incan-add-guideline-btn">+ Aggiungi riga (max 10)</button>
            </div>
        </div>

        <!-- 9. SERVIZI AGGIUNTIVI SU RICHIESTA / CORRELATI (CONDIZIONALE A FLAG) -->
        <div class="incan-pm-card">
            <div class="incan-pm-card-head">
                <strong>9. Servizi aggiuntivi su richiesta / Pacchetti combinabili</strong>
                <label class="incan-pm-toggle">
                    <input type="checkbox" class="incan-flag-toggle" data-target="#incan-sec-extras" name="_incan_enable_extras" value="1" <?php checked($cfg['enable_extras']); ?> />
                    <span>Attiva servizi aggiuntivi / correlati</span>
                </label>
            </div>
            <div class="incan-pm-card-body" id="incan-sec-extras" style="<?php echo $cfg['enable_extras'] ? '' : 'display:none;'; ?>">
                <label style="display:block;font-weight:700;font-size:12px;text-transform:uppercase;color:#475569;margin-bottom:6px;">Servizi Extra Acquistabili / Su Richiesta</label>
                <div id="incan-extras-list" style="margin-bottom:14px;">
                    <?php
                    $e_rows = !empty($cfg['extra_services']) ? $cfg['extra_services'] : array(array('title' => '', 'description' => '', 'price' => ''));
                    foreach ($e_rows as $ex): ?>
                        <div class="incan-pm-row incan-extra-row" style="flex-wrap:wrap;background:#f8fafc;padding:8px;border-radius:6px;border:1px solid #e2e8f0;">
                            <input type="text" name="_incan_extra_titles[]" value="<?php echo esc_attr($ex['title']); ?>" placeholder="Nome servizio (es. Transfer A/R)" style="min-width:180px;" />
                            <input type="text" name="_incan_extra_descs[]" value="<?php echo esc_attr($ex['description']); ?>" placeholder="Breve nota (opzionale)" style="min-width:200px;" />
                            <input type="number" step="0.01" min="0" name="_incan_extra_prices[]" value="<?php echo esc_attr((string) $ex['price']); ?>" placeholder="€ (0 = su richiesta)" style="width:140px;" />
                            <button type="button" class="button incan-remove-row">Rimuovi</button>
                        </div>
                    <?php endforeach; ?>
                </div>
                <button type="button" class="button" id="incan-add-extra-btn">+ Aggiungi Servizio Extra</button>
                <div class="incan-pm-hint" style="margin-bottom:14px;">Inserisci 0 nel prezzo se il servizio è disponibile su richiesta. I servizi con prezzo possono essere selezionati e sommati al checkout.</div>

                <?php if (!empty($other_tours)): ?>
                    <label style="display:block;font-weight:700;font-size:12px;text-transform:uppercase;color:#475569;margin:14px 0 6px;">Altre Offerte / Pacchetti Combinabili</label>
                    <div style="max-height:170px;overflow-y:auto;border:1px solid #cbd5e1;border-radius:6px;padding:10px;background:#fff;display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:6px;">
                        <?php foreach ($other_tours as $ot): ?>
                            <label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
                                <input type="checkbox" name="_incan_related_tour_ids[]" value="<?php echo esc_attr((string) $ot->ID); ?>" <?php checked(in_array($ot->ID, $cfg['related_tour_ids'], true)); ?> />
                                <span><?php echo esc_html($ot->post_title); ?></span>
                            </label>
                        <?php endforeach; ?>
                    </div>
                <?php endif; ?>
            </div>
        </div>
    </div>

    <script>
    jQuery(function($) {
        function updateCounter() {
            var len = $('#incan_short_description').val().length;
            $('#incan-short-desc-counter').text(len + ' / 300').css('color', len > 280 ? '#dc2626' : '#1b5e5f');
        }
        $('#incan_short_description').on('input', updateCounter);
        updateCounter();

        $(document).on('change', '.incan-flag-toggle', function() {
            var target = $($(this).data('target'));
            if ($(this).is(':checked')) { target.slideDown(150); } else { target.slideUp(150); }
        });

        $(document).on('click', '.incan-pm-star-btn', function() {
            var val = parseInt($(this).data('star'), 10);
            $('#incan_difficulty_val').val(val);
            $('#incan-difficulty-label').text(val + ' / 5');
            $('.incan-pm-star-btn').each(function() {
                $(this).toggleClass('active', parseInt($(this).data('star'), 10) <= val);
            });
        });

        var mediaFrame;
        $('#incan-gallery-add-btn').on('click', function(e) {
            e.preventDefault();
            if (mediaFrame) { mediaFrame.open(); return; }
            mediaFrame = wp.media({ title: 'Seleziona foto per carosello', multiple: true, library: { type: 'image' }, button: { text: 'Aggiungi al carosello' } });
            mediaFrame.on('select', function() {
                var selection = mediaFrame.state().get('selection');
                var currentIds = $('#incan_gallery_ids').val() ? $('#incan_gallery_ids').val().split(',').filter(Boolean) : [];
                selection.map(function(att) {
                    att = att.toJSON();
                    if (currentIds.indexOf(String(att.id)) === -1) {
                        currentIds.push(String(att.id));
                        var thumbUrl = (att.sizes && att.sizes.medium) ? att.sizes.medium.url : att.url;
                        $('#incan-gallery-preview').append(
                            '<div class="incan-pm-thumb" data-id="' + att.id + '"><img src="' + thumbUrl + '" /><div class="incan-pm-thumb-actions"><button type="button" class="button-link incan-gallery-remove" style="color:#dc2626;">Rimuovi</button></div></div>'
                        );
                    }
                });
                $('#incan_gallery_ids').val(currentIds.join(','));
            });
            mediaFrame.open();
        });

        $(document).on('click', '.incan-gallery-remove', function() {
            var box = $(this).closest('.incan-pm-thumb');
            box.remove();
            var ids = [];
            $('#incan-gallery-preview .incan-pm-thumb').each(function() { ids.push($(this).data('id')); });
            $('#incan_gallery_ids').val(ids.join(','));
        });

        $(document).on('click', '.incan-add-simple-row', function() {
            var list = $(this).prev('.incan-simple-list');
            var name = list.data('name');
            var placeholder = list.data('placeholder');
            if (list.find('.incan-pm-row').length >= 10) { alert('Massimo 10 righe consentite.'); return; }
            list.append('<div class="incan-pm-row"><input type="text" name="' + name + '[]" placeholder="' + placeholder + '" /><button type="button" class="button incan-remove-row">Rimuovi</button></div>');
        });

        $('#incan-add-guideline-btn').on('click', function() {
            var list = $('#incan-guidelines-list');
            if (list.find('.incan-guideline-row').length >= 10) { alert('Massimo 10 linee guida consentite.'); return; }
            list.append('<div class="incan-pm-row incan-guideline-row"><input type="text" name="_incan_guideline_titles[]" placeholder="Titolo (es. Età / Meteo)" style="max-width:220px;" /><input type="text" name="_incan_guideline_texts[]" placeholder="Dettaglio..." /><button type="button" class="button incan-remove-row">Rimuovi</button></div>');
        });

        $('#incan-add-extra-btn').on('click', function() {
            $('#incan-extras-list').append('<div class="incan-pm-row incan-extra-row" style="flex-wrap:wrap;background:#f8fafc;padding:8px;border-radius:6px;border:1px solid #e2e8f0;"><input type="text" name="_incan_extra_titles[]" placeholder="Nome servizio" style="min-width:180px;" /><input type="text" name="_incan_extra_descs[]" placeholder="Breve nota (opzionale)" style="min-width:200px;" /><input type="number" step="0.01" min="0" name="_incan_extra_prices[]" placeholder="€ (0 = su richiesta)" style="width:140px;" /><button type="button" class="button incan-remove-row">Rimuovi</button></div>');
        });

        $(document).on('click', '.incan-remove-row', function() {
            var row = $(this).closest('.incan-pm-row');
            if (row.siblings('.incan-pm-row').length > 0) {
                row.remove();
            } else {
                row.find('input').val('');
            }
        });

        $('#incan-geocode-btn').on('click', function() {
            var addr = $('#incan_map_address').val().trim();
            if (!addr) { alert('Inserisci prima un indirizzo.'); return; }
            var btn = $(this);
            btn.prop('disabled', true).text('Ricerca...');
            $.getJSON('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(addr), function(res) {
                if (res && res.length > 0) {
                    $('#incan_map_lat').val(res[0].lat);
                    $('#incan_map_lng').val(res[0].lon);
                    $('#incan-geocode-msg').text('Coordinate trovate: ' + res[0].lat + ', ' + res[0].lon).css('color', '#059669');
                } else {
                    $('#incan-geocode-msg').text('Indirizzo non trovato: inserisci latitudine e longitudine manualmente.').css('color', '#dc2626');
                }
            }).always(function() {
                btn.prop('disabled', false).text('Trova Coordinate');
            });
        });
    });
    </script>
    <?php
}

function incantour_render_repeater_card($title, $flag_key, $enabled, $sec_id, $field_name, $items, $placeholder) {
    $rows = !empty($items) ? $items : array('');
    ?>
    <div class="incan-pm-card">
        <div class="incan-pm-card-head">
            <strong><?php echo esc_html($title); ?></strong>
            <label class="incan-pm-toggle">
                <input type="checkbox" class="incan-flag-toggle" data-target="#<?php echo esc_attr($sec_id); ?>" name="<?php echo esc_attr($flag_key); ?>" value="1" <?php checked($enabled); ?> />
                <span>Mostra sezione</span>
            </label>
        </div>
        <div class="incan-pm-card-body" id="<?php echo esc_attr($sec_id); ?>" style="<?php echo $enabled ? '' : 'display:none;'; ?>">
            <div class="incan-simple-list" data-name="<?php echo esc_attr($field_name); ?>" data-placeholder="<?php echo esc_attr($placeholder); ?>">
                <?php foreach ($rows as $row_val): ?>
                    <div class="incan-pm-row">
                        <input type="text" name="<?php echo esc_attr($field_name); ?>[]" value="<?php echo esc_attr($row_val); ?>" placeholder="<?php echo esc_attr($placeholder); ?>" />
                        <button type="button" class="button incan-remove-row">Rimuovi</button>
                    </div>
                <?php endforeach; ?>
            </div>
            <button type="button" class="button incan-add-simple-row">+ Aggiungi riga (max 10)</button>
        </div>
    </div>
    <?php
}

/* ==========================================================================
   4. SALVATAGGIO METADATI PACKAGES MANAGER
   ========================================================================== */
add_action('save_post_tour_package', function($post_id) {
    if (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) return;
    if (wp_is_post_revision($post_id)) return;
    if (!isset($_POST['incantour_package_nonce']) || !wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['incantour_package_nonce'])), 'incantour_save_package_structure')) {
        return;
    }
    if (!current_user_can('edit_post', $post_id)) return;

    update_post_meta($post_id, '_incan_subtitle', sanitize_text_field(wp_unslash($_POST['_incan_subtitle'] ?? '')));
    update_post_meta($post_id, '_incan_schedule_label', sanitize_text_field(wp_unslash($_POST['_incan_schedule_label'] ?? '')));

    $dur_raw = trim((string) wp_unslash($_POST['_incan_duration_hours'] ?? ''));
    if ($dur_raw !== '' && is_numeric($dur_raw)) {
        update_post_meta($post_id, '_incan_duration_hours', max(0, floatval($dur_raw)));
    } else {
        delete_post_meta($post_id, '_incan_duration_hours');
    }

    $status = sanitize_text_field(wp_unslash($_POST['_incan_offer_status'] ?? 'auto'));
    update_post_meta($post_id, '_incan_offer_status', in_array($status, array('auto', 'open', 'closed'), true) ? $status : 'auto');
    update_post_meta($post_id, '_incan_valid_from', sanitize_text_field(wp_unslash($_POST['_incan_valid_from'] ?? '')));
    update_post_meta($post_id, '_incan_valid_to', sanitize_text_field(wp_unslash($_POST['_incan_valid_to'] ?? '')));

    $langs = isset($_POST['_incan_languages']) && is_array($_POST['_incan_languages'])
        ? array_map(function($v) { return sanitize_text_field(wp_unslash($v)); }, $_POST['_incan_languages'])
        : array();
    update_post_meta($post_id, '_incan_languages', $langs);

    $short_desc = mb_substr(sanitize_textarea_field(wp_unslash($_POST['_incan_short_description'] ?? '')), 0, 300);
    update_post_meta($post_id, '_incan_short_description', $short_desc);

    $program = isset($_POST['_incan_program']) ? wp_kses_post(wp_unslash($_POST['_incan_program'])) : '';
    update_post_meta($post_id, '_incan_program', $program);

    // Flag condizionali
    update_post_meta($post_id, '_incan_enable_participants', !empty($_POST['_incan_enable_participants']) ? 1 : 0);
    $min_p = max(1, intval($_POST['_incan_min_participants'] ?? 1));
    $max_p = max($min_p, intval($_POST['_incan_max_participants'] ?? 10));
    update_post_meta($post_id, '_incan_min_participants', $min_p);
    update_post_meta($post_id, '_incan_max_participants', $max_p);

    update_post_meta($post_id, '_incan_enable_difficulty', !empty($_POST['_incan_enable_difficulty']) ? 1 : 0);
    update_post_meta($post_id, '_incan_difficulty', min(5, max(1, intval($_POST['_incan_difficulty'] ?? 3))));

    update_post_meta($post_id, '_incan_enable_gallery', !empty($_POST['_incan_enable_gallery']) ? 1 : 0);
    $gal_str = sanitize_text_field(wp_unslash($_POST['_incan_gallery_ids'] ?? ''));
    $gal_ids = array_values(array_filter(array_map('intval', explode(',', $gal_str))));
    update_post_meta($post_id, '_incan_gallery_ids', $gal_ids);

    update_post_meta($post_id, '_incan_enable_map', !empty($_POST['_incan_enable_map']) ? 1 : 0);
    update_post_meta($post_id, '_incan_map_address', sanitize_text_field(wp_unslash($_POST['_incan_map_address'] ?? '')));
    update_post_meta($post_id, '_incan_map_lat', sanitize_text_field(wp_unslash($_POST['_incan_map_lat'] ?? '')));
    update_post_meta($post_id, '_incan_map_lng', sanitize_text_field(wp_unslash($_POST['_incan_map_lng'] ?? '')));

    update_post_meta($post_id, '_incan_enable_included', !empty($_POST['_incan_enable_included']) ? 1 : 0);
    $inc_raw = isset($_POST['_incan_included_items']) && is_array($_POST['_incan_included_items']) ? $_POST['_incan_included_items'] : array();
    update_post_meta($post_id, '_incan_included_items', incantour_clean_string_list(array_map('wp_unslash', $inc_raw)));

    update_post_meta($post_id, '_incan_enable_not_included', !empty($_POST['_incan_enable_not_included']) ? 1 : 0);
    $not_inc_raw = isset($_POST['_incan_not_included_items']) && is_array($_POST['_incan_not_included_items']) ? $_POST['_incan_not_included_items'] : array();
    update_post_meta($post_id, '_incan_not_included_items', incantour_clean_string_list(array_map('wp_unslash', $not_inc_raw)));

    update_post_meta($post_id, '_incan_enable_guidelines', !empty($_POST['_incan_enable_guidelines']) ? 1 : 0);
    $g_titles = isset($_POST['_incan_guideline_titles']) && is_array($_POST['_incan_guideline_titles']) ? $_POST['_incan_guideline_titles'] : array();
    $g_texts  = isset($_POST['_incan_guideline_texts']) && is_array($_POST['_incan_guideline_texts']) ? $_POST['_incan_guideline_texts'] : array();
    $guidelines = array();
    foreach ($g_texts as $i => $g_txt) {
        $t = sanitize_text_field(wp_unslash($g_titles[$i] ?? ''));
        $x = sanitize_textarea_field(wp_unslash($g_txt));
        if ($t !== '' || $x !== '') {
            $guidelines[] = array('title' => $t, 'text' => $x);
        }
    }
    update_post_meta($post_id, '_incan_guideline_items', array_slice($guidelines, 0, 10));

    update_post_meta($post_id, '_incan_enable_extras', !empty($_POST['_incan_enable_extras']) ? 1 : 0);
    $ex_titles = isset($_POST['_incan_extra_titles']) && is_array($_POST['_incan_extra_titles']) ? $_POST['_incan_extra_titles'] : array();
    $ex_descs  = isset($_POST['_incan_extra_descs']) && is_array($_POST['_incan_extra_descs']) ? $_POST['_incan_extra_descs'] : array();
    $ex_prices = isset($_POST['_incan_extra_prices']) && is_array($_POST['_incan_extra_prices']) ? $_POST['_incan_extra_prices'] : array();
    $extras = array();
    foreach ($ex_titles as $i => $ex_t) {
        $t = sanitize_text_field(wp_unslash($ex_t));
        if ($t === '') continue;
        $d = sanitize_text_field(wp_unslash($ex_descs[$i] ?? ''));
        $p = isset($ex_prices[$i]) && is_numeric($ex_prices[$i]) ? max(0, floatval($ex_prices[$i])) : 0;
        $extras[] = array(
            'id'          => 'extra_' . $post_id . '_' . count($extras),
            'title'       => $t,
            'description' => $d,
            'price'       => $p,
        );
    }
    update_post_meta($post_id, '_incan_extra_services', $extras);

    $rel_ids = isset($_POST['_incan_related_tour_ids']) && is_array($_POST['_incan_related_tour_ids'])
        ? array_values(array_filter(array_map('intval', $_POST['_incan_related_tour_ids'])))
        : array();
    update_post_meta($post_id, '_incan_related_tour_ids', $rel_ids);
}, 20);

/* ==========================================================================
   5. ESPOSIZIONE REST API ("offer_config" & ENDPOINT DISPONIBILITÀ LIVE)
   ========================================================================== */
add_action('rest_api_init', function() {
    register_rest_field('tour_package', 'offer_config', array(
        'get_callback' => function($object) {
            return incantour_build_tour_offer_config(intval($object['id']));
        },
        'schema' => null,
    ));

    register_rest_route('incantour/v1', '/package-availability/(?P<id>\d+)', array(
        'methods'             => WP_REST_Server::READABLE,
        'callback'            => function(WP_REST_Request $request) {
            $id = intval($request['id']);
            $post = get_post($id);
            if (!$post || $post->post_type !== 'tour_package' || $post->post_status !== 'publish') {
                return new WP_REST_Response(array('error' => 'Pacchetto non trovato'), 404);
            }
            $cfg = incantour_build_tour_offer_config($id);
            $price = floatval(str_replace(',', '.', (string) get_post_meta($id, 'Price', true)));

            return new WP_REST_Response(array(
                'id'                  => $id,
                'price'               => $price,
                'offer_status'        => $cfg['offer_status'],
                'valid_from'          => $cfg['valid_from'],
                'valid_to'            => $cfg['valid_to'],
                'is_currently_open'   => $cfg['is_currently_open'],
                'availability_reason' => $cfg['availability_reason'],
                'enable_participants' => $cfg['enable_participants'],
                'min_participants'    => $cfg['min_participants'],
                'max_participants'    => $cfg['max_participants'],
                'languages'           => $cfg['languages'],
                'extra_services'      => $cfg['extra_services'],
                'server_date'         => current_time('Y-m-d'),
            ), 200);
        },
        'permission_callback' => '__return_true',
    ));
});

/* ==========================================================================
   6. CPT "tour_booking" (PRENOTAZIONI TOUR) & IMPOSTAZIONI STRIPE
   ========================================================================== */
add_action('init', function() {
    register_post_type('tour_booking', array(
        'labels' => array(
            'name'          => __('Prenotazioni Tour', 'incantour'),
            'singular_name' => __('Prenotazione Tour', 'incantour'),
            'menu_name'     => __('Prenotazioni Tour', 'incantour'),
            'all_items'     => __('Tutte le Prenotazioni', 'incantour'),
            'edit_item'     => __('Dettagli Prenotazione', 'incantour'),
        ),
        'public'             => false,
        'publicly_queryable' => false,
        'show_ui'            => true,
        'show_in_menu'       => true,
        'capability_type'    => 'post',
        'menu_position'      => 27,
        'menu_icon'          => 'dashicons-tickets-alt',
        'supports'           => array('title', 'custom-fields'),
        'show_in_rest'       => false,
    ));
});

add_action('admin_menu', function() {
    add_submenu_page(
        'edit.php?post_type=tour_booking',
        'Impostazioni Stripe & Pagamenti',
        'Impostazioni Stripe',
        'manage_options',
        'incantour-stripe-settings',
        'incantour_render_stripe_settings_page'
    );
});

function incantour_get_stripe_keys() {
    $mode = get_option('incantour_stripe_mode', 'test');
    $pk   = $mode === 'live'
        ? trim((string) get_option('incantour_stripe_live_pk', ''))
        : trim((string) get_option('incantour_stripe_test_pk', ''));
    $sk   = $mode === 'live'
        ? trim((string) get_option('incantour_stripe_live_sk', ''))
        : trim((string) get_option('incantour_stripe_test_sk', ''));

    return array(
        'mode'            => $mode,
        'publishable_key' => $pk,
        'secret_key'      => $sk,
    );
}

function incantour_create_full_sample_package() {
    $slug = 'demo-costiera-amalfitana-experience-completa';
    $existing = get_posts(array(
        'post_type'      => 'tour_package',
        'name'           => $slug,
        'post_status'    => array('publish', 'draft', 'pending', 'future'),
        'posts_per_page' => 1,
    ));

    $post_args = array(
        'post_type'    => 'tour_package',
        'post_title'   => 'Costiera Amalfitana & Degustazione in Vigna — Experience Completa (Demo)',
        'post_name'    => $slug,
        'post_status'  => 'publish',
        'post_content' => '<p>Un percorso esclusivo tra i sentieri panoramici della Costiera Amalfitana e una storica cantina terrazzata di Ravello, pensato per testare tutte le nuove funzionalità del Packages Manager IncanTour.</p>',
    );

    if (!empty($existing)) {
        $post_args['ID'] = $existing[0]->ID;
        $post_id = wp_update_post($post_args, true);
    } else {
        $post_id = wp_insert_post($post_args, true);
    }

    if (is_wp_error($post_id) || !$post_id) {
        return $post_id;
    }

    // Tassonomia multi-località
    $loc_names = array('Campania', 'Costiera Amalfitana', 'Ravello', 'Amalfi');
    $term_ids  = array();
    foreach ($loc_names as $loc_name) {
        $term = term_exists($loc_name, 'tour_location');
        if (!$term) {
            $term = wp_insert_term($loc_name, 'tour_location');
        }
        if (!is_wp_error($term) && !empty($term['term_id'])) {
            $term_ids[] = intval($term['term_id']);
        }
    }
    if (!empty($term_ids)) {
        wp_set_object_terms($post_id, $term_ids, 'tour_location');
    }

    // Immagini dalla Media Library reale del sito
    $images = get_posts(array(
        'post_type'      => 'attachment',
        'post_mime_type' => 'image',
        'post_status'    => 'inherit',
        'posts_per_page' => 5,
        'orderby'        => 'ID',
        'order'          => 'DESC',
        'fields'         => 'ids',
    ));
    $gallery_ids = !empty($images) ? array_map('intval', $images) : array();
    if (!empty($gallery_ids)) {
        set_post_thumbnail($post_id, $gallery_ids[0]);
    }

    $short_desc = 'Esperienza guidata tra sentieri vista mare, cantina storica a Ravello, degustazione vini DOC e pranzo tipico (Pacchetto Demo con tutte le sezioni attive per i test).';

    // Campi base ACF esistenti
    update_post_meta($post_id, 'Price', '145');
    update_post_meta($post_id, 'Location', 'Costiera Amalfitana, Ravello, Amalfi');
    update_post_meta($post_id, 'description', $short_desc);
    update_post_meta($post_id, 'category', 'Esperienze Enogastronomiche');
    update_post_meta($post_id, 'type', 'Incoming');
    update_post_meta($post_id, 'Tags', 'Costiera, Vino, Trekking, Degustazione, Demo');

    // Campi standard Packages Manager
    update_post_meta($post_id, '_incan_subtitle', 'Dal Sentiero dei Limoni ai vigneti terrazzati tra storia, natura e gusto');
    update_post_meta($post_id, '_incan_duration_hours', 4.5);
    update_post_meta($post_id, '_incan_offer_status', 'auto');
    update_post_meta($post_id, '_incan_valid_from', wp_date('Y-m-d'));
    update_post_meta($post_id, '_incan_valid_to', wp_date('Y-m-d', strtotime('+120 days')));
    update_post_meta($post_id, '_incan_schedule_label', 'Tutti i giorni · 09:30 & 15:00');
    update_post_meta($post_id, '_incan_languages', array('Italiano', 'Inglese', 'Spagnolo', 'Francese'));
    update_post_meta($post_id, '_incan_short_description', $short_desc);
    update_post_meta($post_id, '_incan_program', '<h3>Programma Dettagliato</h3><p><strong>09:30 – Accoglienza e briefing:</strong> Incontro con la guida escursionistica certificata a Ravello e introduzione alla storia rurale della Costiera Amalfitana.</p><p><strong>10:15 – Trekking panoramico:</strong> Passeggiata lungo antiche mulattiere e terrazzamenti di limoni Sfusato Amalfitano con soste fotografiche sui belvedere.</p><p><strong>12:15 – Visita in cantina &amp; degustazione:</strong> Percorso tra i filari storici, degustazione guidata di 4 vini DOC locali e pranzo leggero con prodotti biologici km 0.</p><p><strong>14:00 – Rientro e saluti:</strong> Conclusione dell’esperienza con assistenza concierge IncanTour.</p>');

    // Tutte le sezioni condizionali ABILITATE (= 1) per test completo
    update_post_meta($post_id, '_incan_enable_participants', 1);
    update_post_meta($post_id, '_incan_min_participants', 2);
    update_post_meta($post_id, '_incan_max_participants', 8);

    update_post_meta($post_id, '_incan_enable_difficulty', 1);
    update_post_meta($post_id, '_incan_difficulty', 4);

    update_post_meta($post_id, '_incan_enable_gallery', 1);
    update_post_meta($post_id, '_incan_gallery_ids', $gallery_ids);

    update_post_meta($post_id, '_incan_enable_map', 1);
    update_post_meta($post_id, '_incan_map_address', 'Via San Giovanni del Toro 28, Ravello (SA), Costiera Amalfitana, Italia');
    update_post_meta($post_id, '_incan_map_lat', '40.6489');
    update_post_meta($post_id, '_incan_map_lng', '14.6128');

    update_post_meta($post_id, '_incan_enable_included', 1);
    update_post_meta($post_id, '_incan_included_items', array(
        'Guida escursionistica certificata multilingue per tutta la durata',
        'Visita guidata ai vigneti terrazzati e alla cantina storica',
        'Degustazione di 4 etichette DOC della Costiera Amalfitana',
        'Pranzo leggero con prodotti tipici locali a km 0',
        'Polizza RC Lloyd’s Insurance e assistenza concierge IncanTour H24',
    ));

    update_post_meta($post_id, '_incan_enable_not_included', 1);
    update_post_meta($post_id, '_incan_not_included_items', array(
        'Trasferimento privato da/per hotel (selezionabile nei servizi extra)',
        'Mance ed extra di carattere personale',
        'Ingressi a ville o musei non espressamente indicati nel programma',
    ));

    update_post_meta($post_id, '_incan_enable_guidelines', 1);
    update_post_meta($post_id, '_incan_guideline_items', array(
        array('title' => 'Calzature e abbigliamento', 'text' => 'Indossare scarpe chiuse con suola antiscivolo, cappello e giacca antivento leggera.'),
        array('title' => 'Allergie e intolleranze', 'text' => 'Segnalare opzioni vegetariane, vegane o senza glutine nel campo note al momento della prenotazione.'),
        array('title' => 'Età e requisiti fisici', 'text' => 'Esperienza adatta a partecipanti dai 12 anni in su con buona mobilità su gradoni e sentieri.'),
        array('title' => 'Condizioni meteo', 'text' => 'In caso di allerta meteo arancione/rossa la data viene riprogrammata gratuitamente.'),
    ));

    update_post_meta($post_id, '_incan_enable_extras', 1);
    update_post_meta($post_id, '_incan_extra_services', array(
        array(
            'id'          => 'extra_' . $post_id . '_0',
            'title'       => 'Transfer Privato A/R (Napoli o Sorrento)',
            'description' => 'Auto o minivan Mercedes con autista dedicato',
            'price'       => 60,
        ),
        array(
            'id'          => 'extra_' . $post_id . '_1',
            'title'       => 'Servizio Fotografico Privato (25 scatti)',
            'description' => 'Fotografo professionista lungo i belvedere panoramici',
            'price'       => 85,
        ),
        array(
            'id'          => 'extra_' . $post_id . '_2',
            'title'       => 'Degustazione Riserva / Sommelier Privato',
            'description' => 'Quotazione personalizzata per gruppi privati o ricorrenze',
            'price'       => 0,
        ),
    ));

    $other_ids = get_posts(array(
        'post_type'      => 'tour_package',
        'post_status'    => 'publish',
        'post__not_in'   => array($post_id),
        'posts_per_page' => 3,
        'fields'         => 'ids',
    ));
    update_post_meta($post_id, '_incan_related_tour_ids', array_map('intval', $other_ids));

    return $post_id;
}

function incantour_render_stripe_settings_page() {
    if (!current_user_can('manage_options')) return;

    if (isset($_POST['incan_create_sample_package']) && check_admin_referer('incan_create_sample_nonce')) {
        $sample_id = incantour_create_full_sample_package();
        if (!is_wp_error($sample_id) && $sample_id) {
            $edit_url = get_edit_post_link($sample_id);
            echo '<div class="notice notice-success"><p><strong>Pacchetto Demo Completo creato/aggiornato con successo (ID #' . intval($sample_id) . ')</strong> con tutte le sezioni attivate! <a class="button button-small" href="' . esc_url($edit_url) . '" style="margin-left:8px;">Apri nell’Editor</a></p></div>';
        } else {
            echo '<div class="notice notice-error"><p>Errore durante la creazione del pacchetto demo.</p></div>';
        }
    }

    if (isset($_POST['incan_save_stripe_settings']) && check_admin_referer('incan_stripe_settings_nonce')) {
        update_option('incantour_stripe_mode', sanitize_text_field(wp_unslash($_POST['incantour_stripe_mode'] ?? 'test')));
        update_option('incantour_stripe_test_pk', sanitize_text_field(wp_unslash($_POST['incantour_stripe_test_pk'] ?? '')));
        update_option('incantour_stripe_test_sk', sanitize_text_field(wp_unslash($_POST['incantour_stripe_test_sk'] ?? '')));
        update_option('incantour_stripe_live_pk', sanitize_text_field(wp_unslash($_POST['incantour_stripe_live_pk'] ?? '')));
        update_option('incantour_stripe_live_sk', sanitize_text_field(wp_unslash($_POST['incantour_stripe_live_sk'] ?? '')));
        update_option('incantour_booking_notification_email', sanitize_email(wp_unslash($_POST['incantour_booking_notification_email'] ?? '')));
        echo '<div class="notice notice-success"><p>Impostazioni Stripe salvate correttamente.</p></div>';
    }

    $mode    = get_option('incantour_stripe_mode', 'test');
    $test_pk = get_option('incantour_stripe_test_pk', 'pk_test_51RVXZXFPmwPC3P8RSZjIH3RirILDMSAgkBXSqhABVtv3EANp2MKXG42lPgIKeHXBT13YcjXIb43Lo95kIUtYwSDN00FcUKJejv');
    $test_sk = get_option('incantour_stripe_test_sk', '');
    $live_pk = get_option('incantour_stripe_live_pk', '');
    $live_sk = get_option('incantour_stripe_live_sk', '');
    $notif   = get_option('incantour_booking_notification_email', get_option('admin_email'));
    ?>
    <div class="wrap">
        <h1>Impostazioni Stripe &amp; Prenotazioni IncanTour</h1>
        <p>Inserisci qui le chiavi API del tuo account Stripe per abilitare i pagamenti con carta dal modulo <code>/prenota</code> senza esporre la Secret Key sul frontend.</p>
        <form method="post" style="max-width:720px;background:#fff;padding:24px;border:1px solid #cbd5e1;border-radius:8px;">
            <?php wp_nonce_field('incan_stripe_settings_nonce'); ?>
            <table class="form-table">
                <tr>
                    <th scope="row"><label for="incantour_stripe_mode">Modalità Attiva</label></th>
                    <td>
                        <select name="incantour_stripe_mode" id="incantour_stripe_mode">
                            <option value="test" <?php selected($mode, 'test'); ?>>Modalità Test (Sandbox)</option>
                            <option value="live" <?php selected($mode, 'live'); ?>>Modalità Live (Produzione)</option>
                        </select>
                    </td>
                </tr>
                <tr>
                    <th scope="row"><label for="incantour_stripe_test_pk">Stripe Test Publishable Key (pk_test_...)</label></th>
                    <td><input type="text" class="regular-text" name="incantour_stripe_test_pk" id="incantour_stripe_test_pk" value="<?php echo esc_attr($test_pk); ?>" /></td>
                </tr>
                <tr>
                    <th scope="row"><label for="incantour_stripe_test_sk">Stripe Test Secret Key (sk_test_...)</label></th>
                    <td><input type="password" class="regular-text" name="incantour_stripe_test_sk" id="incantour_stripe_test_sk" value="<?php echo esc_attr($test_sk); ?>" placeholder="sk_test_..." /></td>
                </tr>
                <tr>
                    <th scope="row"><label for="incantour_stripe_live_pk">Stripe Live Publishable Key (pk_live_...)</label></th>
                    <td><input type="text" class="regular-text" name="incantour_stripe_live_pk" id="incantour_stripe_live_pk" value="<?php echo esc_attr($live_pk); ?>" placeholder="pk_live_..." /></td>
                </tr>
                <tr>
                    <th scope="row"><label for="incantour_stripe_live_sk">Stripe Live Secret Key (sk_live_...)</label></th>
                    <td><input type="password" class="regular-text" name="incantour_stripe_live_sk" id="incantour_stripe_live_sk" value="<?php echo esc_attr($live_sk); ?>" placeholder="sk_live_..." /></td>
                </tr>
                <tr>
                    <th scope="row"><label for="incantour_booking_notification_email">Email Notifiche Prenotazioni</label></th>
                    <td><input type="email" class="regular-text" name="incantour_booking_notification_email" id="incantour_booking_notification_email" value="<?php echo esc_attr($notif); ?>" /></td>
                </tr>
            </table>
            <p><button type="submit" name="incan_save_stripe_settings" class="button button-primary">Salva Impostazioni Stripe</button></p>
        </form>

        <div style="max-width:720px;background:#fff;padding:24px;border:1px solid #cbd5e1;border-radius:8px;margin-top:20px;">
            <h2 style="margin-top:0;color:#1b5e5f;">Pacchetto Demo Completo per Test (Tutte le Sezioni Attive)</h2>
            <p style="margin-bottom:14px;">Crea o aggiorna automaticamente un pacchetto di prova in <strong>Tour Packages</strong> (<em>Costiera Amalfitana &amp; Degustazione in Vigna — Experience Completa (Demo)</em>) con <strong>tutti</strong> i campi e le sezioni condizionali abilitate: multi-località, partecipanti min/max, difficoltà 4/5 stelle, durata 4,5 ore, validità attiva, lingue, galleria foto, mappa Google, incluso/non incluso, linee guida, servizi extra a pagamento e pacchetti combinabili.</p>
            <form method="post">
                <?php wp_nonce_field('incan_create_sample_nonce'); ?>
                <button type="submit" name="incan_create_sample_package" class="button button-secondary">Crea / Aggiorna Pacchetto Demo Completo (Test)</button>
            </form>
        </div>
    </div>
    <?php
}

add_filter('manage_tour_booking_posts_columns', function($cols) {
    return array(
        'cb'             => $cols['cb'],
        'title'          => 'Riferimento / Cliente',
        'booking_tour'   => 'Pacchetto Tour',
        'booking_date'   => 'Data & Ospiti',
        'booking_total'  => 'Totale (€)',
        'booking_status' => 'Stato Pagamento',
        'date'           => 'Creata il',
    );
});

add_action('manage_tour_booking_posts_custom_column', function($col, $post_id) {
    switch ($col) {
        case 'booking_tour':
            echo esc_html((string) get_post_meta($post_id, '_booking_tour_title', true));
            break;
        case 'booking_date':
            $d = (string) get_post_meta($post_id, '_booking_date', true);
            $q = intval(get_post_meta($post_id, '_booking_quantity', true));
            echo esc_html($d . ' (' . $q . ' ospiti)');
            break;
        case 'booking_total':
            $t = floatval(get_post_meta($post_id, '_booking_total', true));
            echo $t > 0 ? '€ ' . number_format($t, 2, ',', '.') : 'Su richiesta';
            break;
        case 'booking_status':
            $st = (string) get_post_meta($post_id, '_booking_status', true);
            $labels = array(
                'paid'            => array('PAGATO', '#10b981'),
                'requires_action' => array('3DS IN ATTESA', '#f59e0b'),
                'on_request'      => array('SU RICHIESTA', '#0284c7'),
                'failed'          => array('FALLITO', '#ef4444'),
            );
            $info = $labels[$st] ?? array(strtoupper($st), '#64748b');
            echo '<span style="background:' . esc_attr($info[1]) . ';color:#fff;padding:3px 8px;border-radius:999px;font-weight:700;font-size:11px;">' . esc_html($info[0]) . '</span>';
            break;
    }
}, 10, 2);

add_action('add_meta_boxes', function() {
    add_meta_box('incan_booking_details_box', 'Riepilogo Prenotazione Tour', function($post) {
        $m = function($k) use ($post) { return get_post_meta($post->ID, $k, true); };
        $extras = $m('_booking_extra_services');
        echo '<div style="font-size:14px;line-height:1.6;">';
        echo '<p><strong>Codice Riferimento:</strong> ' . esc_html((string) $m('_booking_ref')) . '</p>';
        echo '<p><strong>Cliente:</strong> ' . esc_html((string) $m('_booking_name')) . ' (<a href="mailto:' . esc_attr((string) $m('_booking_email')) . '">' . esc_html((string) $m('_booking_email')) . '</a>)</p>';
        echo '<p><strong>Telefono:</strong> ' . esc_html((string) $m('_booking_phone') ?: '—') . '</p>';
        echo '<p><strong>Tour:</strong> ' . esc_html((string) $m('_booking_tour_title')) . ' (ID #' . esc_html((string) $m('_booking_tour_id')) . ')</p>';
        echo '<p><strong>Data Prenotata:</strong> ' . esc_html((string) $m('_booking_date')) . ' | <strong>Partecipanti:</strong> ' . esc_html((string) $m('_booking_quantity')) . '</p>';
        echo '<p><strong>Lingua Scelta:</strong> ' . esc_html((string) $m('_booking_language') ?: 'Standard') . '</p>';
        if (!empty($extras) && is_array($extras)) {
            echo '<p><strong>Servizi Extra Selezionati:</strong> ' . esc_html(implode(', ', $extras)) . '</p>';
        }
        echo '<p><strong>Coupon:</strong> ' . esc_html((string) $m('_booking_coupon') ?: 'Nessuno') . '</p>';
        echo '<p><strong>Totale:</strong> € ' . number_format(floatval($m('_booking_total')), 2, ',', '.') . '</p>';
        echo '<p><strong>Stato Pagamento:</strong> ' . esc_html((string) $m('_booking_status')) . ' | <strong>Stripe Intent ID:</strong> <code>' . esc_html((string) $m('_stripe_payment_intent_id') ?: '—') . '</code></p>';
        if ($m('_booking_message')) {
            echo '<p><strong>Note Cliente:</strong><br>' . nl2br(esc_html((string) $m('_booking_message'))) . '</p>';
        }
        echo '</div>';
    }, 'tour_booking', 'normal', 'high');
});

/* ==========================================================================
   7. ENDPOINT REST STRIPE + PRENOTAZIONI ("/tourism/v1/...")
   ========================================================================== */
function incantour_stripe_api_request($endpoint, $method = 'POST', $body = array(), $secret_key = '') {
    $url = 'https://api.stripe.com/v1/' . ltrim($endpoint, '/');
    $args = array(
        'method'  => $method,
        'timeout' => 25,
        'headers' => array(
            'Authorization' => 'Bearer ' . $secret_key,
            'Content-Type'  => 'application/x-www-form-urlencoded',
        ),
    );
    if ($method === 'POST' && !empty($body)) {
        $args['body'] = $body;
    }

    $res = wp_remote_request($url, $args);
    if (is_wp_error($res)) {
        return new WP_Error('stripe_http_error', $res->get_error_message());
    }
    $code = wp_remote_retrieve_response_code($res);
    $json = json_decode(wp_remote_retrieve_body($res), true);
    if ($code >= 400 || isset($json['error'])) {
        $msg = $json['error']['message'] ?? ('Errore Stripe HTTP ' . $code);
        return new WP_Error('stripe_api_error', $msg);
    }
    return $json;
}

function incantour_send_booking_emails($booking_id) {
    $ref     = get_post_meta($booking_id, '_booking_ref', true);
    $name    = get_post_meta($booking_id, '_booking_name', true);
    $email   = get_post_meta($booking_id, '_booking_email', true);
    $phone   = get_post_meta($booking_id, '_booking_phone', true);
    $tour    = get_post_meta($booking_id, '_booking_tour_title', true);
    $date    = get_post_meta($booking_id, '_booking_date', true);
    $qty     = get_post_meta($booking_id, '_booking_quantity', true);
    $lang    = get_post_meta($booking_id, '_booking_language', true);
    $extras  = get_post_meta($booking_id, '_booking_extra_services', true);
    $total   = floatval(get_post_meta($booking_id, '_booking_total', true));
    $status  = get_post_meta($booking_id, '_booking_status', true);
    $message = get_post_meta($booking_id, '_booking_message', true);

    $agency_email = get_option('incantour_booking_notification_email') ?: get_option('admin_email');
    $headers = array('Content-Type: text/html; charset=UTF-8', 'From: IncanTour Web <no-reply@incantour.it>');
    $extras_str = (!empty($extras) && is_array($extras)) ? implode(', ', $extras) : 'Nessuno';
    $status_label = $status === 'paid' ? 'PAGATO CON CARTA (STRIPE)' : 'RICHIESTA RICEVUTA';

    $agency_body = "<div style='font-family:sans-serif;max-width:600px;margin:0 auto;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;'>
        <div style='background:#1b5e5f;color:#fff;padding:18px 20px;'><h2 style='margin:0;color:#e6a532;'>Nuova Prenotazione ($ref)</h2><p style='margin:4px 0 0;'>$status_label</p></div>
        <div style='padding:20px;background:#fff;'>
            <p><strong>Cliente:</strong> $name</p>
            <p><strong>Email:</strong> $email | <strong>Tel:</strong> " . ($phone ?: '—') . "</p>
            <p><strong>Pacchetto:</strong> $tour</p>
            <p><strong>Data:</strong> $date | <strong>Partecipanti:</strong> $qty</p>
            <p><strong>Lingua:</strong> " . ($lang ?: 'Standard') . "</p>
            <p><strong>Servizi Aggiuntivi:</strong> $extras_str</p>
            <p><strong>Totale:</strong> €" . number_format($total, 2, ',', '.') . "</p>
            " . ($message ? "<p><strong>Note:</strong> " . nl2br(esc_html($message)) . "</p>" : "") . "
        </div></div>";

    @wp_mail($agency_email, "[Prenotazione $ref] $tour - $name", $agency_body, $headers);

    if (is_email($email)) {
        $client_body = "<div style='font-family:sans-serif;max-width:600px;margin:0 auto;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;'>
            <div style='background:#1b5e5f;color:#fff;padding:18px 20px;'><h2 style='margin:0;color:#e6a532;'>IncanTour - Conferma Prenotazione</h2><p style='margin:4px 0 0;'>Riferimento: <strong>$ref</strong></p></div>
            <div style='padding:22px;background:#fff;color:#334155;'>
                <p>Gentile <strong>$name</strong>,</p>
                <p>abbiamo registrato con successo la tua prenotazione per <strong>$tour</strong>.</p>
                <ul>
                    <li><strong>Data:</strong> $date</li>
                    <li><strong>Partecipanti:</strong> $qty</li>
                    " . ($lang ? "<li><strong>Lingua:</strong> $lang</li>" : "") . "
                    <li><strong>Servizi Extra:</strong> $extras_str</li>
                    <li><strong>Importo:</strong> " . ($total > 0 ? '€' . number_format($total, 2, ',', '.') : 'Su richiesta') . " ($status_label)</li>
                </ul>
                <p>Il nostro team ti contatterà per qualsiasi dettaglio operativo.<br><strong>Team IncanTour</strong> | +39 338 435 7143</p>
            </div></div>";
        @wp_mail($email, "Conferma Prenotazione IncanTour ($ref)", $client_body, $headers);
    }
}

add_action('rest_api_init', function() {
    register_rest_route('tourism/v1', '/stripe-config', array(
        'methods'             => WP_REST_Server::READABLE,
        'callback'            => function() {
            $keys = incantour_get_stripe_keys();
            return new WP_REST_Response(array(
                'mode'            => $keys['mode'],
                'publishable_key' => $keys['publishable_key'],
                'configured'      => !empty($keys['publishable_key']) && !empty($keys['secret_key']),
            ), 200);
        },
        'permission_callback' => '__return_true',
    ));

    register_rest_route('tourism/v1', '/submit-booking', array(
        'methods'             => WP_REST_Server::CREATABLE,
        'callback'            => 'incantour_handle_submit_booking',
        'permission_callback' => '__return_true',
    ));

    register_rest_route('tourism/v1', '/confirm-booking', array(
        'methods'             => WP_REST_Server::CREATABLE,
        'callback'            => 'incantour_handle_confirm_booking',
        'permission_callback' => '__return_true',
    ));
});

function incantour_handle_submit_booking(WP_REST_Request $request) {
    $params = $request->get_json_params();
    if (empty($params)) {
        $params = $request->get_body_params();
    }

    if (!empty($params['website']) || !empty($params['hp_check']) || !empty($params['honeypot'])) {
        return new WP_REST_Response(array('success' => true, 'message' => 'Prenotazione ricevuta.'), 200);
    }

    $name     = sanitize_text_field($params['name'] ?? '');
    $email    = sanitize_email($params['email'] ?? '');
    $phone    = sanitize_text_field($params['phone'] ?? '');
    $tour_id  = intval($params['tour_id'] ?? 0);
    $tour_str = sanitize_text_field($params['tour'] ?? '');
    $date     = sanitize_text_field($params['date'] ?? '');
    $quantity = intval($params['quantity'] ?? 1);
    $language = sanitize_text_field($params['language'] ?? '');
    $coupon   = strtoupper(sanitize_text_field($params['coupon_code'] ?? ''));
    $message  = sanitize_textarea_field($params['message'] ?? '');
    $pm_id    = sanitize_text_field($params['payment_method_id'] ?? '');
    $extra_ids_req = isset($params['extra_service_ids']) && is_array($params['extra_service_ids'])
        ? array_map('sanitize_key', $params['extra_service_ids'])
        : array();

    $errors = array();
    if (!$name) $errors['name'] = 'Il nome completo è obbligatorio.';
    if (!$email || !is_email($email)) $errors['email'] = 'Inserisci un indirizzo email valido.';
    if (!$tour_id && !$tour_str) $errors['tour'] = 'Seleziona un tour valido.';
    if (!$date) $errors['date'] = 'Seleziona una data desiderata.';
    if ($quantity < 1 || $quantity > 100) $errors['quantity'] = 'Numero partecipanti non valido.';

    if (!empty($errors)) {
        return new WP_REST_Response(array(
            'success' => false,
            'message' => 'Alcuni campi obbligatori non sono validi.',
            'errors'  => $errors,
        ), 400);
    }

    // Validazione autorevole sul pacchetto WordPress
    $tour_post = $tour_id > 0 ? get_post($tour_id) : null;
    $unit_price = 0.0;
    $resolved_title = $tour_str;
    $selected_extra_labels = array();
    $extras_total = 0.0;

    if ($tour_post && $tour_post->post_type === 'tour_package') {
        $resolved_title = wp_strip_all_tags($tour_post->post_title);
        $cfg = incantour_build_tour_offer_config($tour_post->ID);

        if (!$cfg['is_currently_open']) {
            return new WP_REST_Response(array(
                'success' => false,
                'message' => 'Questa offerta non è attualmente disponibile per la prenotazione.',
            ), 400);
        }

        if (!empty($cfg['valid_from']) && $date < $cfg['valid_from']) {
            return new WP_REST_Response(array(
                'success' => false,
                'message' => 'La data selezionata precede il periodo di validità dell\'offerta (' . $cfg['valid_from'] . ').',
            ), 400);
        }
        if (!empty($cfg['valid_to']) && $date > $cfg['valid_to']) {
            return new WP_REST_Response(array(
                'success' => false,
                'message' => 'La data selezionata supera il periodo di validità dell\'offerta (' . $cfg['valid_to'] . ').',
            ), 400);
        }

        if ($cfg['enable_participants']) {
            if ($quantity < $cfg['min_participants'] || $quantity > $cfg['max_participants']) {
                return new WP_REST_Response(array(
                    'success' => false,
                    'message' => 'Questo pacchetto accetta da ' . $cfg['min_participants'] . ' a ' . $cfg['max_participants'] . ' partecipanti.',
                ), 400);
            }
        }

        $unit_price = floatval(str_replace(',', '.', (string) get_post_meta($tour_post->ID, 'Price', true)));

        if ($cfg['enable_extras'] && !empty($cfg['extra_services']) && !empty($extra_ids_req)) {
            foreach ($cfg['extra_services'] as $srv) {
                if (in_array($srv['id'], $extra_ids_req, true)) {
                    $label = $srv['title'] . ($srv['price'] > 0 ? ' (+€' . number_format($srv['price'], 2, ',', '.') . ')' : ' (Su richiesta)');
                    $selected_extra_labels[] = $label;
                    $extras_total += floatval($srv['price']);
                }
            }
        }
    } else {
        $unit_price = max(0.0, floatval(preg_replace('/[^0-9.]/', '', (string) ($params['total'] ?? '0')))) / max(1, $quantity);
    }

    $subtotal = ($unit_price * $quantity) + $extras_total;
    if ($coupon === 'SAVE20' && $subtotal > 0) {
        $subtotal = $subtotal * 0.8;
    }
    $final_total = round(max(0.0, $subtotal), 2);

    $ref = 'INC-' . strtoupper(wp_generate_password(6, false, false));
    $booking_id = wp_insert_post(array(
        'post_title'  => sprintf('[%s] %s - %s', $ref, $name, $resolved_title),
        'post_type'   => 'tour_booking',
        'post_status' => 'publish',
    ));

    if (is_wp_error($booking_id)) {
        return new WP_REST_Response(array('success' => false, 'message' => 'Errore creazione prenotazione.'), 500);
    }

    update_post_meta($booking_id, '_booking_ref', $ref);
    update_post_meta($booking_id, '_booking_name', $name);
    update_post_meta($booking_id, '_booking_email', $email);
    update_post_meta($booking_id, '_booking_phone', $phone);
    update_post_meta($booking_id, '_booking_tour_id', $tour_id);
    update_post_meta($booking_id, '_booking_tour_title', $resolved_title);
    update_post_meta($booking_id, '_booking_date', $date);
    update_post_meta($booking_id, '_booking_quantity', $quantity);
    update_post_meta($booking_id, '_booking_language', $language);
    update_post_meta($booking_id, '_booking_extra_services', $selected_extra_labels);
    update_post_meta($booking_id, '_booking_coupon', $coupon);
    update_post_meta($booking_id, '_booking_total', $final_total);
    update_post_meta($booking_id, '_booking_message', $message);

    // Se importo > 0 -> elaborazione pagamento diretto con Stripe (legacy flow)
    if ($final_total > 0) {
        $keys = incantour_get_stripe_keys();
        if (empty($keys['secret_key'])) {
            update_post_meta($booking_id, '_booking_status', 'failed');
            return new WP_REST_Response(array(
                'success' => false,
                'message' => 'Stripe Secret Key non configurata su WordPress (Prenotazioni Tour -> Impostazioni Stripe).',
            ), 500);
        }
        if (empty($pm_id)) {
            update_post_meta($booking_id, '_booking_status', 'failed');
            return new WP_REST_Response(array(
                'success' => false,
                'message' => 'Dati della carta mancanti. Riprova a inserire la carta.',
            ), 400);
        }

        $intent = incantour_stripe_api_request('payment_intents', 'POST', array(
            'amount'                  => intval(round($final_total * 100)),
            'currency'                => 'eur',
            'payment_method'          => $pm_id,
            'payment_method_types[0]' => 'card',
            'confirm'                 => 'true',
            'receipt_email'           => $email,
            'description'             => 'Prenotazione IncanTour ' . $ref . ': ' . $resolved_title,
            'metadata[booking_id]'    => $booking_id,
            'metadata[booking_ref]'   => $ref,
            'metadata[tour_id]'       => $tour_id,
            'metadata[tour_date]'     => $date,
        ), $keys['secret_key']);

        if (is_wp_error($intent)) {
            update_post_meta($booking_id, '_booking_status', 'failed');
            return new WP_REST_Response(array(
                'success' => false,
                'message' => $intent->get_error_message(),
            ), 400);
        }

        update_post_meta($booking_id, '_stripe_payment_intent_id', sanitize_text_field($intent['id'] ?? ''));

        if (($intent['status'] ?? '') === 'requires_action' || ($intent['status'] ?? '') === 'requires_confirmation') {
            update_post_meta($booking_id, '_booking_status', 'requires_action');
            return new WP_REST_Response(array(
                'success'                      => false,
                'requires_action'              => true,
                'payment_intent_client_secret' => $intent['client_secret'],
                'payment_intent_id'            => $intent['id'],
                'booking_id'                   => $booking_id,
                'booking_ref'                  => $ref,
                'total'                        => $final_total,
            ), 200);
        }

        if (($intent['status'] ?? '') === 'succeeded') {
            update_post_meta($booking_id, '_booking_status', 'paid');
            incantour_send_booking_emails($booking_id);
            return new WP_REST_Response(array(
                'success'        => true,
                'booking_id'     => $booking_id,
                'booking_ref'    => $ref,
                'payment_status' => 'paid',
                'total'          => $final_total,
                'message'        => 'Pagamento completato e prenotazione confermata!',
            ), 200);
        }

        update_post_meta($booking_id, '_booking_status', sanitize_text_field($intent['status'] ?? 'pending'));
        return new WP_REST_Response(array(
            'success' => false,
            'message' => 'Stato pagamento imprevisto: ' . ($intent['status'] ?? 'sconosciuto'),
        ), 400);
    }

    // Pacchetto "Su richiesta" (€0)
    update_post_meta($booking_id, '_booking_status', 'on_request');
    incantour_send_booking_emails($booking_id);
    return new WP_REST_Response(array(
        'success'        => true,
        'booking_id'     => $booking_id,
        'booking_ref'    => $ref,
        'payment_status' => 'on_request',
        'total'          => 0,
        'message'        => 'Richiesta di prenotazione registrata con successo.',
    ), 200);
}

function incantour_handle_confirm_booking(WP_REST_Request $request) {
    $params = $request->get_json_params();
    $booking_id = intval($params['booking_id'] ?? 0);
    $intent_id  = sanitize_text_field($params['payment_intent_id'] ?? '');

    if ($booking_id <= 0 || !$intent_id) {
        return new WP_REST_Response(array('success' => false, 'message' => 'Dati di conferma mancanti.'), 400);
    }

    $keys = incantour_get_stripe_keys();
    if (empty($keys['secret_key'])) {
        return new WP_REST_Response(array('success' => false, 'message' => 'Chiave segreta Stripe non configurata.'), 500);
    }

    $intent = incantour_stripe_api_request('payment_intents/' . rawurlencode($intent_id), 'GET', array(), $keys['secret_key']);
    if (is_wp_error($intent)) {
        return new WP_REST_Response(array('success' => false, 'message' => $intent->get_error_message()), 400);
    }

    $saved_intent_id = (string) get_post_meta($booking_id, '_stripe_payment_intent_id', true);
    if ($saved_intent_id !== $intent_id || ($intent['status'] ?? '') !== 'succeeded') {
        return new WP_REST_Response(array('success' => false, 'message' => 'Verifica pagamento 3DS non riuscita.'), 400);
    }

    update_post_meta($booking_id, '_booking_status', 'paid');
    incantour_send_booking_emails($booking_id);

    return new WP_REST_Response(array(
        'success'        => true,
        'booking_id'     => $booking_id,
        'booking_ref'    => get_post_meta($booking_id, '_booking_ref', true),
        'payment_status' => 'paid',
        'message'        => 'Pagamento 3DS verificato e prenotazione confermata!',
    ), 200);
}
