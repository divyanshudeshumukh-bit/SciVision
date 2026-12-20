import { useEffect, useState, type ComponentType } from 'react';

interface ImageWithFallbackProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackIcon: ComponentType<{ className?: string }>;
  fallbackLabel?: string;
}

export function ImageWithFallback({
  src,
  alt,
  className = '',
  fallbackIcon: Icon,
  fallbackLabel,
}: ImageWithFallbackProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-dark-surface-container via-dark-surface-container-high to-dark-surface-container-lowest text-dark-primary/70 ${className}`}
        role="img"
        aria-label={alt}
      >
        <Icon className="w-8 h-8" />
        {fallbackLabel && (
          <span className="font-mono text-[11px] text-dark-on-surface-variant px-2 text-center">
            {fallbackLabel}
          </span>
        )}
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
