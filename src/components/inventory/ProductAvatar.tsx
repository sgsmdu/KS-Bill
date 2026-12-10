import React, { useState } from 'react';
import { getProductAvatarTone } from '../../utils/inventoryLogic';

interface ProductAvatarProps {
  image?: string;
  shortcutCode: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

export const ProductAvatar: React.FC<ProductAvatarProps> = ({
  image,
  shortcutCode,
  name,
  size = 'md',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const tone = getProductAvatarTone(shortcutCode);

  const dim =
    size === 'sm'
      ? 'w-8 h-8 text-[11px] rounded-lg'
      : size === 'lg'
        ? 'w-12 h-12 text-sm rounded-xl'
        : 'w-10 h-10 text-xs rounded-lg';

  if (image && !imgFailed) {
    return (
      <img
        src={image}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${dim} object-cover border border-slate-200 shrink-0 bg-white`}
      />
    );
  }

  return (
    <div
      aria-label={`${name} avatar`}
      className={`${dim} ${tone.bg} ${tone.text} font-mono font-bold flex items-center justify-center shrink-0 border border-black/5`}
    >
      {(shortcutCode || name.slice(0, 2)).slice(0, 3).toUpperCase()}
    </div>
  );
};
