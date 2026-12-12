// The call being made right now. It is created on the first action (record, objection, result,
// "Parou em" or branch) and every change is saved strictly in order, always with the full state.
import { api } from './dom.js';

const blank = () => ({
  id: null,
  createdAt: null,
  branch: null,
  branchChosen: false,
  stoppedAt: null,
  result: null,
  objections: [],
  error: null,
});

/**
 * @param {{businessId: string, getScriptVersion: () => string, onChange?: (state: object) => void}} options
 */
export function createCallSession({ businessId, getScriptVersion, onChange = () => {} }) {
  let state = blank();
  let creating = null;
  let generation = 0;
  let queue = Promise.resolve();

  const set = (patch) => {
    state = { ...state, ...patch };
    onChange(state);
  };

  /** Creates the call once. Resolves with its id, or null when it could not be created. */
  function ensure() {
    if (state.id) return Promise.resolve(state.id);
    if (!creating) {
      const owner = generation;
      creating = api('POST', `/api/businesses/${encodeURIComponent(businessId)}/calls`, {
        scriptVersion: getScriptVersion(),
        branch: state.branch,
      })
        .then(({ call }) => {
          if (owner === generation) set({ id: call.id, createdAt: call.createdAt, error: null });
          return call.id;
        })
        .catch((error) => {
          if (owner === generation) {
            creating = null;
            set({ error: error.message });
          }
          return null;
        });
    }
    return creating;
  }

  function save() {
    const owner = generation;
    queue = queue.then(async () => {
      const id = await ensure();
      if (!id || owner !== generation) return;
      const { branch, stoppedAt, result, objections } = state;
      try {
        await api('PATCH', `/api/calls/${encodeURIComponent(id)}`, { branch, stoppedAt, result, objections });
        if (state.error) set({ error: null });
      } catch (error) {
        set({ error: error.message });
      }
    });
    return queue;
  }

  return {
    get state() {
      return state;
    },
    ensure,
    /** Suggests the branch from the cheat card, without saving and without overriding a manual choice. */
    prime(branch) {
      if (!state.branchChosen && state.branch !== branch) set({ branch });
    },
    setBranch(branch) {
      set({ branch, branchChosen: true });
      return save();
    },
    setStoppedAt(stoppedAt) {
      set({ stoppedAt });
      return save();
    },
    setResult(result) {
      set({ result });
      return save();
    },
    addObjection(id, at = new Date()) {
      set({ objections: [...state.objections, { id, at: at.toISOString() }] });
      return save();
    },
    /** "Nova chamada": the next action creates a new call. */
    reset() {
      generation += 1;
      creating = null;
      state = blank();
      onChange(state);
    },
  };
}
