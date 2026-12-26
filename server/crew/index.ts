import { ZodError } from "zod";
import { dailyVerse } from "./dailyVerse";
import { inventory } from "./inventory";
import { locationOrders, locations } from "./locations";
import { notices } from "./notices";
import { handlePhotos } from "./photos";
import { CrewError, type CrewContext, type CrewEnv } from "./shared";
import { todos } from "./todos";
import { crewEmails, users } from "./users";

export { isCrewEmailAllowed, upsertCrewUser } from "./users";

const modules = {
  inventory,
  locations,
  locationOrders,
  notices,
  todos,
  users,
  crewEmails,
  dailyVerse,
};
const guestRoutes = new Set([
  "locations.list",
  "inventory.list",
  "dailyVerse.get",
]);

function json(value: unknown, status = 200) {
  return Response.json(value ?? null, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function readArgs(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new CrewError(400, "Invalid JSON request body");
  }
}

export async function handleCrew(
  request: Request,
  env: CrewEnv,
  email: string | null
): Promise<Response> {
  const { pathname } = new URL(request.url);
  const ctx = { ...env, email };
  try {
    if (pathname === "/api/photos" || pathname.startsWith("/api/photos/")) {
      return await handlePhotos(request, ctx, pathname);
    }

    const match = /^\/api\/data\/([a-zA-Z]+)\.([a-zA-Z]+)$/.exec(pathname);
    if (!match) throw new CrewError(404, "Endpoint not found");
    const [, module, name] = match;
    if (!Object.hasOwn(modules, module))
      throw new CrewError(404, "Endpoint not found");
    const endpoints: Record<
      string,
      (ctx: CrewContext, args: unknown) => unknown
    > = modules[module as keyof typeof modules];
    if (!Object.hasOwn(endpoints, name))
      throw new CrewError(404, "Endpoint not found");
    if (request.method !== "POST")
      throw new CrewError(405, "Method not allowed");
    if (email === null && !guestRoutes.has(`${module}.${name}`)) {
      throw new CrewError(401, "Authentication required");
    }
    return json(await endpoints[name](ctx, await readArgs(request)));
  } catch (error) {
    if (error instanceof CrewError)
      return json({ error: error.message }, error.status);
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      return json(
        {
          error: issue.path.length
            ? `${issue.path.join(".")}: ${issue.message}`
            : issue.message,
        },
        400
      );
    }
    console.error("Crew request failed", error);
    return json({ error: "Internal server error" }, 500);
  }
}
