import type { PlanAction, QuickAddPlan } from '../../shared/quick-add.js';
import type { Snapshot } from './context.js';
import type { QuickAddRequest } from './parser.js';

export function resolveAction(action: PlanAction, snap: Snapshot, input: string): QuickAddPlan[] {
  void action;
  void snap;
  void input;
  throw new Error('not built');
}

export function planRuleRequest(request: QuickAddRequest, snap: Snapshot, rulesOnly: boolean): QuickAddPlan[] {
  void request;
  void snap;
  void rulesOnly;
  throw new Error('not built');
}
