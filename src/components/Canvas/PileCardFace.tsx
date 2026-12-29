import type { PileCardModel } from '../../utils/pileCardFace';

export function PileCardFace({
    face,
    isDark,
}: {
    face: PileCardModel;
    isDark: boolean;
}) {
    if (face.kind === 'image' && face.thumbUrl) {
        return <img className="stack-card__thumb" src={face.thumbUrl} alt="" draggable={false} />;
    }
    if (face.kind === 'audio') {
        return (
            <div className={`stack-card__face stack-card__face--audio ${isDark ? 'stack-card__face--dark' : 'stack-card__face--light'}`}>
                {face.text ? <span className="stack-card__face-title">{face.text}</span> : null}
                <div className="stack-card__wave" aria-hidden>
                    {Array.from({ length: 18 }, (_, index) => (
                        <span
                            key={index}
                            className="stack-card__wave-bar"
                            style={{ height: `${22 + ((index * 7) % 28)}%` }}
                        />
                    ))}
                </div>
            </div>
        );
    }
    if (face.kind === 'text' && face.text) {
        return (
            <div className={`stack-card__face stack-card__face--text ${isDark ? 'stack-card__face--dark' : 'stack-card__face--light'}`}>
                <p className="stack-card__face-body">{face.text}</p>
            </div>
        );
    }
    return (
        <div className={`stack-card__face stack-card__face--other ${isDark ? 'stack-card__face--dark' : 'stack-card__face--light'}`}>
            {face.text ? <span className="stack-card__face-title">{face.text}</span> : <span className="stack-card__placeholder" />}
        </div>
    );
}
