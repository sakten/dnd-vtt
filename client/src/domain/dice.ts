/** Грань броска d20: значение и признак «оставлена» (advantage/disadvantage). */
export interface DiceRollFace {
  value: number;
  kept: boolean;
}
