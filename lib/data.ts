import { useEffect } from "react";
import {
  useQuery as useRemoteQuery,
  useMutation as useRemoteMutation,
  useQueryClient,
} from "@tanstack/react-query";
import type { Queries, Mutations } from "./types/data";
import { callbackPath } from "./navigation";

type Args = Record<string, unknown>;
function login() {
  window.location.replace(
    "/login?callbackUrl=" +
      encodeURIComponent(callbackPath(location.pathname + location.search))
  );
}
async function request<T>(
  name: string,
  args: Args,
  signal?: AbortSignal
): Promise<T> {
  const response = await fetch("/api/data/" + name, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
    signal,
  });
  if (response.status === 401 && !location.pathname.startsWith("/guest/"))
    login();
  const value = await response.json();
  if (!response.ok)
    throw new Error((value as { error?: string })?.error || "無法載入資料");
  return value as T;
}

export function useQuery<K extends keyof Queries>(
  name: K,
  args: Args | "skip" = {}
) {
  const result = useRemoteQuery({
    queryKey: ["crew", name, args],
    queryFn: ({ signal }) =>
      request<Queries[K]>(name, args === "skip" ? {} : args, signal),
    enabled: typeof window !== "undefined" && args !== "skip",
    throwOnError: true,
    refetchInterval: args !== "skip" && args.guest ? 30000 : false,
  });
  return result.data;
}

export function useMutation<K extends keyof Mutations>(name: K) {
  const client = useQueryClient();
  return useRemoteMutation({
    mutationFn: (args: Mutations[K]) =>
      request<K extends "todos.generateUploadUrl" ? string : unknown>(
        name,
        args
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ["crew"] }),
  }).mutateAsync;
}

export function useCrewDailyVerse(date: string) {
  const client = useQueryClient();
  // A verse is shared across crew pages and has its own UTC-day lifecycle.
  const query = useRemoteQuery({
    queryKey: ["dailyVerse", date],
    queryFn: ({ signal }) =>
      request<Queries["dailyVerse.get"]>("dailyVerse.get", {}, signal),
    enabled: typeof window !== "undefined",
    staleTime: Infinity,
    placeholderData: (previous) => previous ?? undefined,
  });
  const refresh = useRemoteMutation({
    mutationFn: () => request("dailyVerse.refreshVerse", {}),
    onSuccess: (_, refreshedDate: string) =>
      client.invalidateQueries({ queryKey: ["dailyVerse", refreshedDate] }),
  }).mutateAsync;
  return { verse: query.data, refresh };
}

export function useLiveUpdates(expiresAt: number) {
  const client = useQueryClient();
  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout>;
    let socket: WebSocket;
    let delay = 1000;
    function refresh() {
      void client.invalidateQueries({ queryKey: ["crew"] });
      window.dispatchEvent(new Event("cdf-change"));
    }
    function connect() {
      if (closed) return;
      if (Date.now() >= expiresAt) return window.location.reload();
      const url = new URL("/api/events", location.origin);
      url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(url);
      socket.onopen = () => {
        delay = 1000;
        refresh();
      };
      socket.onmessage = refresh;
      socket.onclose = () => {
        if (!closed) retry = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 30000);
      };
    }
    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      socket?.close();
    };
  }, [client, expiresAt]);
}
