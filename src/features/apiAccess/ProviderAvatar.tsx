import type { CSSProperties } from 'react';
import { Server } from 'lucide-react';
import { PROVIDER_LOGOS } from './providerCatalog';

export function ProviderAvatar({ icon }: { icon?: string }) {
    const src = icon && PROVIDER_LOGOS[icon];
    const uploaded = icon && /^data:image\/(png|jpeg|webp);base64,/.test(icon) ? icon : undefined;
    return <span className="api-access-avatar" aria-hidden="true">{src ? <span className="model-brand-logo" style={{ width: '100%', height: '100%', '--model-brand-logo': `url(${JSON.stringify(src)})` } as CSSProperties} /> : uploaded ? <img src={uploaded} alt="" /> : <Server size={18} strokeWidth={1.5} />}</span>;
}
