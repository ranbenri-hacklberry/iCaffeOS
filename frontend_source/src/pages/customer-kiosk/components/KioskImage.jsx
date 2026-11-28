import React, { useState } from 'react';

/** Square-cropped dish image with a calm monogram fallback. */
const KioskImage = ({ src, alt, className = '', rounded = 'rounded-2xl' }) => {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const show = src && !failed;
  return (
    <div className={`relative aspect-square w-full overflow-hidden bg-slate-100 ${rounded} ${className}`}>
      {show ? (
        <img
          src={src}
          alt={alt || ''}
          draggable={false}
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-orange-50 to-slate-100">
          <span className="text-4xl font-extrabold text-orange-300 select-none">{(alt || '?').trim().charAt(0)}</span>
        </div>
      )}
    </div>
  );
};

export default KioskImage;
