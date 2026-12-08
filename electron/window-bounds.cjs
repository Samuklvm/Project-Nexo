'use strict';

function fitWorkArea(workArea, preferred = { width: 1500, height: 980, minWidth: 1100, minHeight: 700 }) {
  const width = Number.isFinite(workArea?.width) && workArea.width > 0 ? Math.floor(workArea.width) : preferred.width;
  const height = Number.isFinite(workArea?.height) && workArea.height > 0 ? Math.floor(workArea.height) : preferred.height;
  const fittedWidth = Math.min(preferred.width, width);
  const fittedHeight = Math.min(preferred.height, height);
  return {
    width: fittedWidth,
    height: fittedHeight,
    minWidth: Math.min(preferred.minWidth, fittedWidth),
    minHeight: Math.min(preferred.minHeight, fittedHeight)
  };
}

module.exports = { fitWorkArea };
