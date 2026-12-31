import { useState } from 'react';
import { Pill } from 'lucide-react';

interface MedicineImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
}

export function MedicineImage({ src, alt, className = 'w-full h-full object-cover' }: MedicineImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#EEF3F8] text-[#0B5FA5]/70 p-4">
        <Pill className="w-8 h-8 mb-2 stroke-[1.5]" />
        <span className="text-xs text-center text-[#526071] line-clamp-2">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
