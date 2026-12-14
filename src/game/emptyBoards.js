export const createEmptyPlayerBoard = () => Array.from({ length: 100 }, () => ({
  shipName: null,
  ohit: false,
  omiss: false,
}));

export const createEmptyOpponentBoard = () => Array.from({ length: 100 }, () => ({
  shipName: null,
  hit: false,
  miss: false,
  destroy: false,
}));
