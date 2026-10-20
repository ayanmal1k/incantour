"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

export function BlogIdRedirect() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const id = searchParams?.get("id");

  useEffect(() => {
    if (id) {
      router.replace(`/blog/${id}`);
    }
  }, [id, router]);

  return null;
}
