import { withAccessScope } from './access.js';
import { getModel, setCurrentModel } from './dataModel.js';
import { requestWithProjectRole } from './permissions.js';
import { resolveProjectRole } from './projectRoles.js';
import { requestAfterLock } from './whatIfAccess.js';

export async function withDocxWriteScope(tx, req, pid, run) {
  const fresh = await requestAfterLock(tx, req, pid);
  const role = await resolveProjectRole(tx, pid, fresh.auth.userId);
  const level = Math.min(fresh.auth.clearanceLevel, req.auth.clearanceLevel ?? 1);
  return withAccessScope(
    level,
    async () => {
      const model = await getModel(tx, pid);
      setCurrentModel(model);
      return run(requestWithProjectRole(req, pid, role, level, model));
    },
    fresh.auth.userId,
  );
}
