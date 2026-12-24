/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as _auth from "../_auth.js";
import type * as cdf from "../cdf.js";
import type * as cdfAssignments from "../cdfAssignments.js";
import type * as cdfAuth from "../cdfAuth.js";
import type * as cdfMigration from "../cdfMigration.js";
import type * as cdfPrivacy from "../cdfPrivacy.js";
import type * as cdfPush from "../cdfPush.js";
import type * as cdfPushConfig from "../cdfPushConfig.js";
import type * as cdfPushDelivery from "../cdfPushDelivery.js";
import type * as cdfStore from "../cdfStore.js";
import type * as cdfValidators from "../cdfValidators.js";
import type * as crewEmails from "../crewEmails.js";
import type * as crons from "../crons.js";
import type * as dailyVerse from "../dailyVerse.js";
import type * as emails from "../emails.js";
import type * as http from "../http.js";
import type * as inventory from "../inventory.js";
import type * as locationOrders from "../locationOrders.js";
import type * as locations from "../locations.js";
import type * as notices from "../notices.js";
import type * as todos from "../todos.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  _auth: typeof _auth;
  cdf: typeof cdf;
  cdfAssignments: typeof cdfAssignments;
  cdfAuth: typeof cdfAuth;
  cdfMigration: typeof cdfMigration;
  cdfPrivacy: typeof cdfPrivacy;
  cdfPush: typeof cdfPush;
  cdfPushConfig: typeof cdfPushConfig;
  cdfPushDelivery: typeof cdfPushDelivery;
  cdfStore: typeof cdfStore;
  cdfValidators: typeof cdfValidators;
  crewEmails: typeof crewEmails;
  crons: typeof crons;
  dailyVerse: typeof dailyVerse;
  emails: typeof emails;
  http: typeof http;
  inventory: typeof inventory;
  locationOrders: typeof locationOrders;
  locations: typeof locations;
  notices: typeof notices;
  todos: typeof todos;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
