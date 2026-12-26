import type { TodoPriority, TodoStatus, TodoListResponse } from "./todos";

export type Id<T extends string> = string & { readonly __table?: T };
interface Fields {
  users: {
    name: string;
    email: string;
    normalizedEmail: string;
    imageUrl?: string;
    createdAt: number;
    lastSeenAt: number;
  };
  locations: { name: string; isActive: boolean; createdAt: number };
  inventory: {
    name: string;
    qty: number;
    locationId?: Id<"locations">;
    isActive: boolean;
    updatedAt: number;
    updatedByUserId: Id<"users">;
    updatedByEmail: string;
    remarks?: string;
  };
  locationOrders: {
    userId: Id<"users">;
    locationId: Id<"locations">;
    order: number;
    updatedAt: number;
  };
  notices: {
    content: string;
    isActive: boolean;
    createdAt: number;
    updatedAt: number;
    createdByUserId: Id<"users">;
    createdByEmail: string;
  };
  todos: {
    name: string;
    status: TodoStatus;
    remarks?: string;
    photoId?: string;
    reminderDate?: number;
    reminderTime?: string;
    priority?: TodoPriority;
    assigneeId?: Id<"users">;
    assigneeName?: string;
    assigneeImageUrl?: string;
    parentId?: Id<"todos">;
    isActive: boolean;
    createdAt: number;
    updatedAt: number;
    createdByUserId: Id<"users">;
    createdByEmail: string;
  };
}
export type Doc<T extends keyof Fields> = Fields[T] & {
  _id: Id<T>;
  _creationTime: number;
};
export interface Queries {
  "users.getCurrent": Doc<"users"> | null;
  "users.list": Doc<"users">[];
  "locations.list": Doc<"locations">[];
  "locationOrders.listWithOrders": {
    location: Doc<"locations">;
    order: number | null;
  }[];
  "inventory.list": {
    groups: {
      location: Doc<"locations"> | null;
      items: (Doc<"inventory"> & { updatedByCurrentName: string })[];
    }[];
    totalCount: number;
  };
  "todos.list": TodoListResponse;
  "notices.list": (Doc<"notices"> & {
    createdByCurrentName: string;
    canEdit: boolean;
  })[];
  "dailyVerse.get": { text: string; reference: string; date: string } | null;
}
type ById = { id: string };
type TodoFields = {
  name: string;
  remarks?: string;
  priority?: TodoPriority | "";
  status?: TodoStatus;
  assigneeId?: string;
  reminderDate?: number | null;
  reminderTime?: string;
};
export interface Mutations {
  "users.updateName": { name: string };
  "dailyVerse.refreshVerse": Record<string, never>;
  "locations.create": { name: string };
  "locations.update": ById & { name: string };
  "locations.remove": ById;
  "locationOrders.upsert": { locationId: string; order: number };
  "locationOrders.remove": { locationId: string };
  "locationOrders.batchUpdateOrder": { locationIds: string[] };
  "inventory.create": { name?: string; locationId?: string };
  "inventory.updateName": ById & { name: string };
  "inventory.updateRemarks": ById & { remarks: string };
  "inventory.updateQty": ById & { qty: number };
  "inventory.updateLocation": ById & { locationId?: string };
  "inventory.remove": ById;
  "todos.create": TodoFields;
  "todos.update": ById & Partial<TodoFields>;
  "todos.remove": ById;
  "todos.generateUploadUrl": Record<string, never>;
  "todos.setPhoto": ById & { storageId: string };
  "todos.removePhoto": ById;
  "notices.create": { content: string };
  "notices.update": ById & { content: string };
  "notices.remove": ById;
}
