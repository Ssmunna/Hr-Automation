/**
 * Registry of scheduled action types. A module registers each type it schedules:
 *   registerActionType('offer.send', { permission: 'offer.create', handler: async (action, deps) => {…} })
 * `permission` decides who may hold, resume, cancel or run it from the generic endpoints;
 * `handler` re-checks the business state and applies the effect (idempotent).
 */
const types = new Map();

export const registerActionType = (type, config) => types.set(type, config);
export const getActionType = (type) => types.get(type);
export const clearActionTypes = () => types.clear();
