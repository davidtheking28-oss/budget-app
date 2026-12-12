import { useEffect, useRef, useState } from 'react';
import { motionOK } from '../motion.js';

export default function Amount({ value, format }) {
  const [shown, setShown] = useState(value);
  const current = useRef(value);
  useEffect(() => {
    const from = current.current;
    if (from === value) return;
    if (!motionOK() || !Number.isFinite(from) || !Number.isFinite(value)) {
      current.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    let frame;
    const step = now => {
      const t = Math.min(1, Math.max(0, (now - start) / 200));
      current.current = t < 1 ? from + (value - from) * (1 - (1 - t) ** 3) : value;
      setShown(current.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return format(shown);
}
