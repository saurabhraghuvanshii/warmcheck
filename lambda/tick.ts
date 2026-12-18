// The every-minute scheduler Lambda (EventBridge Scheduler -> here). The rules are in lib/tick.ts.

import { runTick } from "../lib/tick";

export const handler = async () => runTick();
