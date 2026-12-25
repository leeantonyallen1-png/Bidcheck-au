"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export function AccountNav() {
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((response) => response.json())
      .then((data: { signedIn?: boolean; email?: string }) => {
        if (data.signedIn && data.email) setEmail(data.email);
      })
      .catch(() => undefined);
  }, []);

  return (
    <>
      <Link href="/tenders">My Tenders</Link>
      <Link href="/account">{email ? email : "Account"}</Link>
    </>
  );
}
