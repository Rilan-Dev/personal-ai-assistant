import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';

/** A small isolated clock so elapsed updates do not re-render the chat transcript. */
export const AgentElapsedClock = React.memo(function AgentElapsedClock({ startedAtMs }: { startedAtMs: number }) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [startedAtMs]);

  const seconds = Math.max(0, Math.floor((now - startedAtMs) / 1_000));
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = seconds % 60;
  const elapsed = hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${minutes}:${String(remainder).padStart(2, '0')}`;

  return <Text style={{ fontFamily: 'sans-serif', fontSize: 11, color: '#8D9AB5' }}
    accessibilityElementsHidden importantForAccessibility="no">· {elapsed}</Text>;
});
