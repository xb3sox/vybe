import type { Toast } from "@base-ui/react/toast";

type ToastManager = ReturnType<typeof Toast.createToastManager>;
type ToastEvent = Parameters<Parameters<ToastManager[" subscribe"]>[0]>[0];

let counter = 0;
const nextId = () =>
  `toast-${(++counter).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * The same contract as base-ui's `createToastManager`, without importing the toast
 * components, so code can raise a toast without shipping them. Toasts raised before a
 * `<Toaster>` listens are kept and replayed when it mounts; `onDemand` lets a lazy
 * `<Toaster>` load on the first toast.
 */
const createLightToastManager = () => {
  const listeners = new Set<(data: ToastEvent) => void>();
  const demand = new Set<() => void>();
  const pending: ToastEvent[] = [];

  const emit = (data: ToastEvent) => {
    if (listeners.size === 0) {
      pending.push(data);
      demand.forEach((callback) => callback());
      return;
    }
    listeners.forEach((listener) => listener(data));
  };

  const manager: ToastManager & {
    onDemand: (callback: () => void) => () => void;
    /** Hands over (and forgets) the queued toasts, e.g. to a fallback when the viewport cannot load. */
    takePending: () => ToastEvent[];
  } = {
    " subscribe": (listener) => {
      listeners.add(listener);
      pending.splice(0).forEach((data) => listener(data));
      return () => {
        listeners.delete(listener);
      };
    },
    add: (options) => {
      const id = options.id || nextId();
      emit({
        action: "add",
        options: { ...options, id, transitionStatus: "starting" },
      });
      return id;
    },
    close: (id) => emit({ action: "close", options: { id } }),
    update: (id, updates) =>
      emit({ action: "update", options: { ...updates, id } }),
    promise: (promiseValue, options) => {
      let handled = promiseValue;
      emit({
        action: "promise",
        options: {
          ...options,
          promise: promiseValue,
          setPromise: (promise: typeof promiseValue) => {
            handled = promise;
          },
        },
      });
      return handled;
    },
    onDemand: (callback) => {
      demand.add(callback);
      if (pending.length > 0) callback();
      return () => {
        demand.delete(callback);
      };
    },
    takePending: () => pending.splice(0),
  };

  return manager;
};

export type { ToastEvent };

export const toast = createLightToastManager();
