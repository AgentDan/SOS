// Все числа, которые потом сможет менять администратор.
// epsilon — допуск сравнения геометрии из-за дробей, не правило расстановки.

export const defaultSettings = {
  gap: 20,
  step: 100,
  doorZoneDepth: 900,
  maxWarnings: 2,
  rotations: Object.freeze([0, 90, 180, 270]),
  epsilon: 1e-6
};

Object.freeze(defaultSettings);
