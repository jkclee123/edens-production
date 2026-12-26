import { useSession } from "@/lib/session";
export function useUserEmail() {
  return useSession().data?.user.email;
}
