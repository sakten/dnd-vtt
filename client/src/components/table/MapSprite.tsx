import type { MapInfo } from 'shared/domain';
import { Image as KonvaImage } from 'react-konva';
import { useImage } from '../../lib/useImage';
import { thumbUrl, screenUrl } from '../../lib/imageVariants';

/** Фон карты: полноразмерный webp, screen-вариант или превью — что загрузилось. */
export default function MapSprite({ map }: { map: MapInfo }) {
  const image = useImage(map.url, undefined, { retries: 4 });
  const screenSource = screenUrl(map.url);
  const screen = useImage(screenSource === map.url ? undefined : screenSource, undefined, { retries: 2 });
  const preview = useImage(thumbUrl(map.url));
  const shown = image ?? screen ?? preview;
  if (!shown) return null;
  return <KonvaImage image={shown} width={map.width} height={map.height} listening={false} />;
}
