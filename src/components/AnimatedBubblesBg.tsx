import { memo } from 'react';

const BUBBLES = [
  { size: 'w-56 h-56', pos: 'top-[4%] left-[2%]', anim: 'bubble-anim-a', opacity: 'opacity-28' },
  { size: 'w-72 h-72', pos: 'top-[12%] right-[2%]', anim: 'bubble-anim-b', opacity: 'opacity-22' },
  { size: 'w-28 h-28', pos: 'top-[52%] left-[10%]', anim: 'bubble-anim-c', opacity: 'opacity-24' },
  { size: 'w-44 h-44', pos: 'bottom-[10%] right-[12%]', anim: 'bubble-anim-a', opacity: 'opacity-24' },
  { size: 'w-24 h-24', pos: 'bottom-[28%] left-[44%]', anim: 'bubble-anim-b', opacity: 'opacity-18' },
  { size: 'w-64 h-64', pos: 'bottom-[-6%] left-[-4%]', anim: 'bubble-anim-c', opacity: 'opacity-22' },
];

export const AnimatedBubblesBg = memo(function AnimatedBubblesBg() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden z-0"
    >
      <div className="bonzz-gradient-sweep absolute inset-[-8%]" />
      {BUBBLES.map((b, idx) => (
        <div
          key={idx}
          className={`bonzz-bubble-orb absolute ${b.size} ${b.pos} ${b.anim} ${b.opacity}`}
        />
      ))}
    </div>
  );
});
