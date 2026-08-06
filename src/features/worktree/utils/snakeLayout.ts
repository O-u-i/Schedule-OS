interface SnakeLayoutNode {
  id: string;
  width: number;
  height: number;
}

export function snakeLayout(
  nodes: SnakeLayoutNode[],
  orderedIds: string[]
): Map<string, { x: number; y: number }> {
  const columnCount = Math.max(1, Math.ceil(Math.sqrt(orderedIds.length / 2)));
  const rowsPerColumn = Math.max(1, Math.ceil(orderedIds.length / columnCount));
  const widestNode = Math.max(180, ...nodes.map((node) => node.width || 0));
  const tallestNode = Math.max(72, ...nodes.map((node) => node.height || 0));
  const columnGap = widestNode * 1.5 + 110;
  const rowGap = tallestNode * 1.5 + 70;
  const positions = new Map<string, { x: number; y: number }>();

  orderedIds.forEach((id, index) => {
    const column = Math.floor(index / rowsPerColumn);
    const offset = index % rowsPerColumn;
    const row = column % 2 === 0 ? offset : rowsPerColumn - 1 - offset;
    positions.set(id, { x: 60 + column * columnGap, y: 60 + row * rowGap });
  });

  return positions;
}
