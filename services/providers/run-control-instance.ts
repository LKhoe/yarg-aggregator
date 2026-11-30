import { RunControl, createRunControl } from "./run-control";
import { createRedisStore } from "./run-control-redis";
import { createDbRunRepo } from "./run-repo";

let instance: RunControl | null = null;

/** The production run control: Redis store + Drizzle repo. Created on first use. */
export function getRunControl(): RunControl {
  instance ??= createRunControl({ store: createRedisStore(), repo: createDbRunRepo() });
  return instance;
}
