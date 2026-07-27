import { useCallback, useRef, useState } from "react";

export function useHistory<T>(initial: T) {
  const past = useRef<T[]>([]);
  const present = useRef(initial);
  const future = useRef<T[]>([]);
  const [, render] = useState(0);

  const reset = useCallback((value: T) => {
    past.current = [];
    present.current = value;
    future.current = [];
    render((value) => value + 1);
  }, []);

  const push = useCallback((value: T) => {
    past.current.push(present.current);
    present.current = value;
    future.current = [];
    render((value) => value + 1);
  }, []);

  const undo = useCallback(() => {
    const previous = past.current.pop();
    if (previous === undefined) return null;
    future.current.unshift(present.current);
    present.current = previous;
    render((value) => value + 1);
    return previous;
  }, []);

  const redo = useCallback(() => {
    const next = future.current.shift();
    if (next === undefined) return null;
    past.current.push(present.current);
    present.current = next;
    render((value) => value + 1);
    return next;
  }, []);

  return {
    current: present.current,
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
    reset,
    push,
    undo,
    redo
  };
}
