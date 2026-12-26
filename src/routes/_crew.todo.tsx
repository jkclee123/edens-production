import { createFileRoute } from "@tanstack/react-router";

import { TodoBoard } from "@/components/todo";

export const Route = createFileRoute("/_crew/todo")({ component: TodoBoard });
