import type { Actor } from "@/auth/actor";
import type { Permission } from "@/auth/permissions";
import { AppError } from "@/shared/errors";

/* Throws unless there is an actor holding `permission`. */
export function requirePermission(
  actor: Actor | null | undefined,
  permission: Permission,
): asserts actor is Actor {
  if (!actor) throw new AppError("unauthenticated", "Sign in as an administrator.");
  if (!actor.permissions.has(permission)) {
    throw new AppError("forbidden", "You do not have permission to do this.", {
      permission,
    });
  }
}
