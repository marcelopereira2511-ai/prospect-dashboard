// Runs async tasks with at most `concurrency` at the same time, in the order they were added.
// Used for the sheets chosen after an area search, so Apify is not asked for too much at once.

/**
 * @param {number} concurrency
 * @returns {{push: (task: () => Promise<unknown>) => Promise<unknown>, readonly active: number, readonly waiting: number}}
 */
export function createQueue(concurrency) {
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new RangeError('A fila precisa de pelo menos 1 tarefa ao mesmo tempo.');
  let active = 0;
  const waiting = [];

  const pump = () => {
    while (active < concurrency && waiting.length > 0) {
      const { task, resolve, reject } = waiting.shift();
      active += 1;
      Promise.resolve()
        .then(task)
        .then(resolve, reject)
        .finally(() => {
          active -= 1;
          pump();
        });
    }
  };

  return {
    push(task) {
      return new Promise((resolve, reject) => {
        waiting.push({ task, resolve, reject });
        pump();
      });
    },
    get active() {
      return active;
    },
    get waiting() {
      return waiting.length;
    },
  };
}
