import React from 'react';

export type ChipTone = 'neutral' | 'info' | 'danger' | 'severe' | 'medium' | 'light';

const Chip: React.FC<{ tone: ChipTone; children: React.ReactNode }> = ({ tone, children }) => (
  <span className={`chip chip-${tone}`}>{children}</span>
);

export default Chip;
