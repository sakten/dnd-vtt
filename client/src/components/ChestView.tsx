import { useEffect, useState } from 'react';
import { Circle, Group, Image as KonvaImage, Rect } from 'react-konva';
import type { Chest } from 'shared/domain';
import {
  DEFAULT_CHEST_VARIANT,
  cachedChestImage,
  chestSpriteUri,
  loadChestSprite,
  preloadChestSprites,
} from './chestSprite';

interface ChestViewProps {
  chest: Chest;
  cellPx: number;
  scale: number;
  hovered?: boolean;
  /** Вариант спрайта (0–4); по умолчанию первый. */
  variant?: number;
}

/**
 * Сундук на карте (1×1 клетка): спрайт из `chestSprite.ts` (открыт/закрыт) +
 * бейдж замка. Векторная логика игры и лаба `?chest-lab` используют одни спрайты.
 */
export default function ChestView({
  chest,
  cellPx,
  scale,
  hovered,
  variant = DEFAULT_CHEST_VARIANT,
}: ChestViewProps) {
  const open = chest.open === true;
  const uri = chestSpriteUri(variant, open);
  const [image, setImage] = useState<HTMLImageElement | null>(() => cachedChestImage(uri));

  useEffect(() => {
    const cached = cachedChestImage(uri);
    if (cached) {
      setImage(cached);
      return;
    }
    let alive = true;
    void loadChestSprite(uri)
      .then((img) => {
        if (alive) setImage(img);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [uri]);

  const locked = !open && (chest.pickDc ?? 0) > 0;
  const side = cellPx;
  const badgeR = Math.max(side * 0.105, 6 / scale);

  return (
    <Group x={chest.x} y={chest.y} listening={false}>
      {hovered && (
        <Rect
          x={-side / 2 + 1.5 / scale}
          y={-side / 2 + 1.5 / scale}
          width={side - 3 / scale}
          height={side - 3 / scale}
          stroke="#7c9cff"
          strokeWidth={1.6 / scale}
          dash={[6 / scale, 4 / scale]}
          cornerRadius={4 / scale}
        />
      )}
      {image && <KonvaImage image={image} x={-side / 2} y={-side / 2} width={side} height={side} />}
      {locked && (
        <Group x={side * 0.33} y={-side * 0.33}>
          <Circle
            radius={badgeR}
            fill="#3a1416"
            stroke="#e06c75"
            strokeWidth={Math.max(1.2 / scale, 1)}
          />
          <Circle radius={badgeR * 0.27} y={-badgeR * 0.13} fill="#f3b5b9" />
          <Rect
            x={-badgeR * 0.14}
            y={-badgeR * 0.05}
            width={badgeR * 0.28}
            height={badgeR * 0.45}
            fill="#f3b5b9"
            cornerRadius={badgeR * 0.08}
          />
        </Group>
      )}
    </Group>
  );
}

preloadChestSprites();
