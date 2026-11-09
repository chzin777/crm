"use client";

import { createAuthClient } from "better-auth/react";

// Sem baseURL fixa: o cliente fala com a mesma origem em que a página foi aberta.
export const authClient = createAuthClient(
  process.env.NEXT_PUBLIC_APP_URL ? { baseURL: process.env.NEXT_PUBLIC_APP_URL } : {},
);
