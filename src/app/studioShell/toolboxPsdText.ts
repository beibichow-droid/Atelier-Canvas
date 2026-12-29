export type PsdTextSpec = {
    text: string;
    fontPostScriptName?: string;
    fontSize: number;
    leading?: number;
    color: [number, number, number, number?];
    x: number;
    y: number;
    justification?: 'left' | 'right' | 'center';
    fauxBold?: boolean;
};

function makeWriter() {
    const bytes: number[] = [];
    const u8 = (value: number) => bytes.push(value & 255);
    const u16 = (value: number) => bytes.push((value >> 8) & 255, value & 255);
    const u32 = (value: number) => bytes.push((value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255);
    const f64 = (value: number) => {
        const buf = new ArrayBuffer(8);
        new DataView(buf).setFloat64(0, value, false);
        const view = new Uint8Array(buf);
        for (let i = 0; i < 8; i += 1) bytes.push(view[i]);
    };
    const ascii = (text: string) => {
        for (let i = 0; i < text.length; i += 1) u8(text.charCodeAt(i));
    };
    const raw = (data: Uint8Array) => {
        for (let i = 0; i < data.length; i += 1) u8(data[i]);
    };
    const key = (id: string) => {
        if (id.length === 4) {
            u32(0);
            ascii(id);
        } else {
            u32(id.length);
            ascii(id);
        }
    };
    const utf16be = (text: string) => {
        for (let i = 0; i < text.length; i += 1) {
            u16(text.charCodeAt(i));
        }
    };
    const descText = (text: string) => {
        u32(text.length + 1);
        utf16be(text);
        u16(0);
    };
    const enumField = (fieldKey: string, typeId: string, valueId: string) => {
        key(fieldKey);
        ascii('enum');
        key(typeId);
        key(valueId);
    };
    const doubleField = (fieldKey: string, value: number) => {
        key(fieldKey);
        ascii('doub');
        f64(value);
    };
    const longField = (fieldKey: string, value: number) => {
        key(fieldKey);
        ascii('long');
        u32(value);
    };
    return {
        u8,
        u16,
        u32,
        f64,
        ascii,
        raw,
        key,
        utf16be,
        descText,
        enumField,
        doubleField,
        longField,
        bytes: () => Uint8Array.from(bytes),
    };
}

function encodePdfUtf16String(text: string): Uint8Array {
    const out: number[] = [0x28, 0xfe, 0xff]; // '(' + UTF-16BE BOM
    const pushByte = (b: number) => {
        if (b === 0x5c || b === 0x28 || b === 0x29) {
            out.push(0x5c, b);
        } else {
            out.push(b);
        }
    };
    for (let i = 0; i < text.length; i += 1) {
        const unit = text.charCodeAt(i);
        pushByte((unit >> 8) & 0xff);
        pushByte(unit & 0xff);
    }
    out.push(0x29); // ')'
    return Uint8Array.from(out);
}

function pushAscii(target: number[], text: string) {
    for (let i = 0; i < text.length; i += 1) target.push(text.charCodeAt(i) & 0xff);
}

function pushBytes(target: number[], data: Uint8Array) {
    for (let i = 0; i < data.length; i += 1) target.push(data[i]);
}

function buildResourceDictBlock(fontPostScriptName: string): string {
    return fontPostScriptName;
}

function formatFloat(value: number, digits = 2): string {
    const rounded = Number(value.toFixed(digits));
    const str = rounded.toFixed(digits);
    if (digits === 5) return str.replace(/0+$/, '').replace(/\.$/, '.0');
    return str;
}

function buildSharedResourceSection(fontPostScriptName: string): Uint8Array {
    const out: number[] = [];
    const appendStr = (s: string) => pushAscii(out, s);
    const appendPdfStr = (s: string) => pushBytes(out, encodePdfUtf16String(s));

    appendStr('\n\t\t/KinsokuSet [\n\t\t<<\n\t\t\t/Name ');
    appendPdfStr('PhotoshopKinsokuHard');
    appendStr('\n\t\t\t/NoStart ');
    appendPdfStr('\u3001\u3002\uff0c\uff0e\u30fb\uff1a\uff1b\uff1f\uff01\u30fc\u2015\u2019\u201d\uff09\u3015\uff3d\uff5d\u3009\u300b\u300d\u300f\u3011\u30fd\u30fe\u309d\u309e\u3005\u3041\u3043\u3045\u3047\u3049\u3063\u3083\u3085\u3087\u308e\u30a1\u30a3\u30a5\u30a7\u30a9\u30c3\u30e3\u30e5\u30e7\u30ee\u30f5\u30f6\u309b\u309c?!)]},.:;\u2103\u2109\u00a2\uff05\u2030');
    appendStr('\n\t\t\t/NoEnd ');
    appendPdfStr('\u2018\u201c\uff08\u3014\uff3b\uff5b\u3008\u300a\u300c\u300e\u3010([{\uffe5\uff04\u00a3\uff20\u00a7\u3012\uff03');
    appendStr('\n\t\t\t/Keep ');
    appendPdfStr('\u2015\u2025');
    appendStr('\n\t\t\t/Hanging ');
    appendPdfStr('\u3001\u3002.,');
    appendStr('\n\t\t>>\n\t\t<<\n\t\t\t/Name ');
    appendPdfStr('PhotoshopKinsokuSoft');
    appendStr('\n\t\t\t/NoStart ');
    appendPdfStr('\u3001\u3002\uff0c\uff0e\u30fb\uff1a\uff1b\uff1f\uff01\u2019\u201d\uff09\u3015\uff3d\uff5d\u3009\u300b\u300d\u300f\u3011\u30fd\u30fe\u309d\u309e\u3005');
    appendStr('\n\t\t\t/NoEnd ');
    appendPdfStr('\u2018\u201c\uff08\u3014\uff3b\uff5b\u3008\u300a\u300c\u300e\u3010');
    appendStr('\n\t\t\t/Keep ');
    appendPdfStr('\u2015\u2025');
    appendStr('\n\t\t\t/Hanging ');
    appendPdfStr('\u3001\u3002.,');
    appendStr('\n\t\t>>\n\t\t]\n\t\t/MojiKumiSet [\n');
    for (let i = 1; i <= 4; i += 1) {
        appendStr('\t\t<<\n\t\t\t/InternalName ');
        appendPdfStr(`Photoshop6MojiKumiSet${i}`);
        appendStr('\n\t\t>>\n');
    }
    appendStr('\t\t]\n\t\t/TheNormalStyleSheet 0\n\t\t/TheNormalParagraphSheet 0\n');
    appendStr('\t\t/ParagraphSheetSet [\n\t\t<<\n\t\t\t/Name ');
    appendPdfStr('Normal RGB');
    appendStr(
        '\n\t\t\t/DefaultStyleSheet 0\n' +
        '\t\t\t/Properties\n\t\t\t<<\n' +
        '\t\t\t\t/Justification 0\n' +
        '\t\t\t\t/FirstLineIndent 0.0\n' +
        '\t\t\t\t/StartIndent 0.0\n' +
        '\t\t\t\t/EndIndent 0.0\n' +
        '\t\t\t\t/SpaceBefore 0.0\n' +
        '\t\t\t\t/SpaceAfter 0.0\n' +
        '\t\t\t\t/AutoHyphenate true\n' +
        '\t\t\t\t/HyphenatedWordSize 6\n' +
        '\t\t\t\t/PreHyphen 2\n' +
        '\t\t\t\t/PostHyphen 2\n' +
        '\t\t\t\t/ConsecutiveHyphens 8\n' +
        '\t\t\t\t/Zone 36.0\n' +
        '\t\t\t\t/WordSpacing [ .8 1.0 1.33 ]\n' +
        '\t\t\t\t/LetterSpacing [ 0.0 0.0 0.0 ]\n' +
        '\t\t\t\t/GlyphSpacing [ 1.0 1.0 1.0 ]\n' +
        '\t\t\t\t/AutoLeading 1.2\n' +
        '\t\t\t\t/LeadingType 0\n' +
        '\t\t\t\t/Hanging false\n' +
        '\t\t\t\t/Burasagari false\n' +
        '\t\t\t\t/KinsokuOrder 0\n' +
        '\t\t\t\t/EveryLineComposer false\n' +
        '\t\t\t>>\n\t\t>>\n\t\t]\n',
    );
    appendStr('\t\t/StyleSheetSet [\n\t\t<<\n\t\t\t/Name ');
    appendPdfStr('Normal RGB');
    appendStr(
        '\n\t\t\t/StyleSheetData\n\t\t\t<<\n' +
        '\t\t\t\t/Font 1\n' +
        '\t\t\t\t/FontSize 12.0\n' +
        '\t\t\t\t/FauxBold false\n' +
        '\t\t\t\t/FauxItalic false\n' +
        '\t\t\t\t/AutoLeading true\n' +
        '\t\t\t\t/Leading 0.0\n' +
        '\t\t\t\t/HorizontalScale 1.0\n' +
        '\t\t\t\t/VerticalScale 1.0\n' +
        '\t\t\t\t/Tracking 0\n' +
        '\t\t\t\t/AutoKerning true\n' +
        '\t\t\t\t/Kerning 0\n' +
        '\t\t\t\t/BaselineShift 0.0\n' +
        '\t\t\t\t/FontCaps 0\n' +
        '\t\t\t\t/FontBaseline 0\n' +
        '\t\t\t\t/Underline false\n' +
        '\t\t\t\t/Strikethrough false\n' +
        '\t\t\t\t/Ligatures true\n' +
        '\t\t\t\t/DLigatures false\n' +
        '\t\t\t\t/BaselineDirection 2\n' +
        '\t\t\t\t/Tsume 0.0\n' +
        '\t\t\t\t/StyleRunAlignment 2\n' +
        '\t\t\t\t/Language 0\n' +
        '\t\t\t\t/NoBreak false\n' +
        '\t\t\t\t/FillColor\n\t\t\t\t<<\n\t\t\t\t\t/Type 1\n\t\t\t\t\t/Values [ 1.0 0.0 0.0 0.0 ]\n\t\t\t\t>>\n' +
        '\t\t\t\t/StrokeColor\n\t\t\t\t<<\n\t\t\t\t\t/Type 1\n\t\t\t\t\t/Values [ 1.0 0.0 0.0 0.0 ]\n\t\t\t\t>>\n' +
        '\t\t\t\t/FillFlag true\n' +
        '\t\t\t\t/StrokeFlag false\n' +
        '\t\t\t\t/FillFirst true\n' +
        '\t\t\t\t/YUnderline 1\n' +
        '\t\t\t\t/OutlineWidth 1.0\n' +
        '\t\t\t\t/CharacterDirection 0\n' +
        '\t\t\t\t/HindiNumbers false\n' +
        '\t\t\t\t/Kashida 1\n' +
        '\t\t\t\t/DiacriticPos 2\n' +
        '\t\t\t>>\n\t\t>>\n\t\t]\n',
    );
    appendStr('\t\t/FontSet [\n\t\t<<\n\t\t\t/Name ');
    appendPdfStr('AdobeInvisFont');
    appendStr('\n\t\t\t/Script 0\n\t\t\t/FontType 0\n\t\t\t/Synthetic 0\n\t\t>>\n\t\t<<\n\t\t\t/Name ');
    appendPdfStr(buildResourceDictBlock(fontPostScriptName));
    appendStr(
        '\n\t\t\t/Script 0\n\t\t\t/FontType 0\n\t\t\t/Synthetic 0\n\t\t>>\n\t\t]\n' +
        '\t\t/SuperscriptSize .583\n' +
        '\t\t/SuperscriptPosition .333\n' +
        '\t\t/SubscriptSize .583\n' +
        '\t\t/SubscriptPosition .333\n' +
        '\t\t/SmallCapSize .7\n',
    );
    return Uint8Array.from(out);
}

function buildEngineData(spec: PsdTextSpec, psText: string): Uint8Array {
    const fontName = spec.fontPostScriptName || 'MicrosoftYaHei-Bold';
    const runLen = psText.length + 1;
    const justification = spec.justification === 'center' ? 2 : spec.justification === 'right' ? 1 : 0;
    const r = Math.min(255, Math.max(0, spec.color[0])) / 255;
    const g = Math.min(255, Math.max(0, spec.color[1])) / 255;
    const b = Math.min(255, Math.max(0, spec.color[2])) / 255;
    const a = Math.min(255, Math.max(0, spec.color[3] ?? 255)) / 255;
    const fauxBold = spec.fauxBold ? 'true' : 'false';
    const leadingBlock = typeof spec.leading === 'number' && Number.isFinite(spec.leading) && spec.leading > 0
        ? `\t\t\t\t\t\t/AutoLeading false\n\t\t\t\t\t\t/Leading ${formatFloat(spec.leading, 2)}\n`
        : `\t\t\t\t\t\t/AutoLeading true\n`;
    const sharedRes = buildSharedResourceSection(fontName);

    const out: number[] = [];
    pushAscii(out, '\n\n<<\n\t/EngineDict\n\t<<\n\t\t/Editor\n\t\t<<\n\t\t\t/Text ');
    pushBytes(out, encodePdfUtf16String(`${psText}\r`));
    pushAscii(
        out,
        '\n\t\t>>\n' +
        '\t\t/ParagraphRun\n\t\t<<\n' +
        '\t\t\t/DefaultRunData\n\t\t\t<<\n' +
        '\t\t\t\t/ParagraphSheet\n\t\t\t\t<<\n\t\t\t\t\t/DefaultStyleSheet 0\n\t\t\t\t\t/Properties\n\t\t\t\t\t<<\n\t\t\t\t\t>>\n\t\t\t\t>>\n' +
        '\t\t\t\t/Adjustments\n\t\t\t\t<<\n\t\t\t\t\t/Axis [ 1.0 0.0 1.0 ]\n\t\t\t\t\t/XY [ 0.0 0.0 ]\n\t\t\t\t>>\n' +
        '\t\t\t>>\n' +
        '\t\t\t/RunArray [\n\t\t\t<<\n' +
        '\t\t\t\t/ParagraphSheet\n\t\t\t\t<<\n' +
        '\t\t\t\t\t/DefaultStyleSheet 0\n' +
        '\t\t\t\t\t/Properties\n\t\t\t\t\t<<\n' +
        `\t\t\t\t\t\t/Justification ${justification}\n` +
        '\t\t\t\t\t\t/FirstLineIndent 0.0\n' +
        '\t\t\t\t\t\t/StartIndent 0.0\n' +
        '\t\t\t\t\t\t/EndIndent 0.0\n' +
        '\t\t\t\t\t\t/SpaceBefore 0.0\n' +
        '\t\t\t\t\t\t/SpaceAfter 0.0\n' +
        '\t\t\t\t\t\t/AutoHyphenate true\n' +
        '\t\t\t\t\t\t/HyphenatedWordSize 6\n' +
        '\t\t\t\t\t\t/PreHyphen 2\n' +
        '\t\t\t\t\t\t/PostHyphen 2\n' +
        '\t\t\t\t\t\t/ConsecutiveHyphens 8\n' +
        '\t\t\t\t\t\t/Zone 36.0\n' +
        '\t\t\t\t\t\t/WordSpacing [ .8 1.0 1.33 ]\n' +
        '\t\t\t\t\t\t/LetterSpacing [ 0.0 0.0 0.0 ]\n' +
        '\t\t\t\t\t\t/GlyphSpacing [ 1.0 1.0 1.0 ]\n' +
        '\t\t\t\t\t\t/AutoLeading 1.2\n' +
        '\t\t\t\t\t\t/LeadingType 0\n' +
        '\t\t\t\t\t\t/Hanging false\n' +
        '\t\t\t\t\t\t/Burasagari false\n' +
        '\t\t\t\t\t\t/KinsokuOrder 0\n' +
        '\t\t\t\t\t\t/EveryLineComposer false\n' +
        '\t\t\t\t\t>>\n\t\t\t\t>>\n' +
        '\t\t\t\t/Adjustments\n\t\t\t\t<<\n\t\t\t\t\t/Axis [ 1.0 0.0 1.0 ]\n\t\t\t\t\t/XY [ 0.0 0.0 ]\n\t\t\t\t>>\n' +
        '\t\t\t>>\n\t\t\t]\n' +
        `\t\t\t/RunLengthArray [ ${runLen} ]\n` +
        '\t\t\t/IsJoinable 1\n' +
        '\t\t>>\n' +
        '\t\t/StyleRun\n\t\t<<\n' +
        '\t\t\t/DefaultRunData\n\t\t\t<<\n\t\t\t\t/StyleSheet\n\t\t\t\t<<\n\t\t\t\t\t/StyleSheetData\n\t\t\t\t\t<<\n\t\t\t\t\t>>\n\t\t\t\t>>\n\t\t\t>>\n' +
        '\t\t\t/RunArray [\n\t\t\t<<\n' +
        '\t\t\t\t/StyleSheet\n\t\t\t\t<<\n\t\t\t\t\t/StyleSheetData\n\t\t\t\t\t<<\n' +
        '\t\t\t\t\t\t/Font 1\n' +
        `\t\t\t\t\t\t/FontSize ${formatFloat(spec.fontSize, 2)}\n` +
        `\t\t\t\t\t\t/FauxBold ${fauxBold}\n` +
        leadingBlock +
        '\t\t\t\t\t\t/AutoKerning true\n' +
        '\t\t\t\t\t\t/Kerning 0\n' +
        '\t\t\t\t\t\t/FillColor\n\t\t\t\t\t\t<<\n\t\t\t\t\t\t\t/Type 1\n' +
        `\t\t\t\t\t\t\t/Values [ ${formatFloat(a, 5)} ${formatFloat(r, 5)} ${formatFloat(g, 5)} ${formatFloat(b, 5)} ]\n` +
        '\t\t\t\t\t\t>>\n' +
        '\t\t\t\t\t>>\n\t\t\t\t>>\n' +
        '\t\t\t>>\n\t\t\t]\n' +
        `\t\t\t/RunLengthArray [ ${runLen} ]\n` +
        '\t\t\t/IsJoinable 2\n' +
        '\t\t>>\n' +
        '\t\t/GridInfo\n\t\t<<\n' +
        '\t\t\t/GridIsOn false\n' +
        '\t\t\t/ShowGrid false\n' +
        '\t\t\t/GridSize 18.0\n' +
        '\t\t\t/GridLeading 22.0\n' +
        '\t\t\t/GridColor\n\t\t\t<<\n\t\t\t\t/Type 1\n\t\t\t\t/Values [ 1.0 0.0 0.0 1.0 ]\n\t\t\t>>\n' +
        '\t\t\t/GridLeadingFillColor\n\t\t\t<<\n\t\t\t\t/Type 1\n\t\t\t\t/Values [ 1.0 0.0 0.0 1.0 ]\n\t\t\t>>\n' +
        '\t\t\t/AlignLineHeightToGridFlags false\n' +
        '\t\t>>\n' +
        '\t\t/AntiAlias 4\n' +
        '\t\t/UseFractionalGlyphWidths true\n' +
        '\t\t/Rendered\n\t\t<<\n' +
        '\t\t\t/Version 1\n' +
        '\t\t\t/Shapes\n\t\t\t<<\n' +
        '\t\t\t\t/WritingDirection 0\n' +
        '\t\t\t\t/Children [\n\t\t\t\t<<\n' +
        '\t\t\t\t\t/ShapeType 0\n' +
        '\t\t\t\t\t/Procession 0\n' +
        '\t\t\t\t\t/Lines\n\t\t\t\t\t<<\n\t\t\t\t\t\t/WritingDirection 0\n\t\t\t\t\t\t/Children [ ]\n\t\t\t\t\t>>\n' +
        '\t\t\t\t\t/Cookie\n\t\t\t\t\t<<\n\t\t\t\t\t\t/Photoshop\n\t\t\t\t\t\t<<\n' +
        '\t\t\t\t\t\t\t/ShapeType 0\n' +
        '\t\t\t\t\t\t\t/PointBase [ 0.0 0.0 ]\n' +
        '\t\t\t\t\t\t\t/Base\n\t\t\t\t\t\t\t<<\n' +
        '\t\t\t\t\t\t\t\t/ShapeType 0\n' +
        '\t\t\t\t\t\t\t\t/TransformPoint0 [ 1.0 0.0 ]\n' +
        '\t\t\t\t\t\t\t\t/TransformPoint1 [ 0.0 1.0 ]\n' +
        '\t\t\t\t\t\t\t\t/TransformPoint2 [ 0.0 0.0 ]\n' +
        '\t\t\t\t\t\t\t>>\n\t\t\t\t\t\t>>\n\t\t\t\t\t>>\n' +
        '\t\t\t\t>>\n\t\t\t\t]\n\t\t\t>>\n\t\t>>\n\t>>\n',
    );
    pushAscii(out, '\t/ResourceDict\n\t<<');
    pushBytes(out, sharedRes);
    pushAscii(out, '\t>>\n\t/DocumentResources\n\t<<');
    pushBytes(out, sharedRes);
    pushAscii(out, '\t>>\n>>');
    return Uint8Array.from(out);
}

/** 写入 Photoshop 图层 ID 附加块 (`8BIMlyid`)，确保 PSD 图层工坊与 PS 脚本稳定寻址。 */
export function buildLayerIdBlock(layerId: number): Uint8Array {
    const w = makeWriter();
    w.ascii('8BIM');
    w.ascii('lyid');
    w.u32(4);
    w.u32(layerId);
    return w.bytes();
}

/** 写入 Photoshop 原生点文字附加块 (`8BIMTySh`)，可在 Photoshop / PSD 图层工坊中直接双击编辑文字。 */
export function buildTypeToolBlock(spec: PsdTextSpec, textIndex: number): Uint8Array {
    const psText = (spec.text || '').replace(/\r\n/g, '\r').replace(/\n/g, '\r');
    const engineData = buildEngineData(spec, psText);

    const body = makeWriter();
    body.u16(1); // version
    body.f64(1); body.f64(0); body.f64(0); body.f64(1); body.f64(spec.x); body.f64(spec.y); // transform
    body.u16(50); // text_version
    body.u32(16); // descriptor_version

    // TxLr descriptor
    body.descText('');
    body.key('TxLr');
    body.u32(6); // 6 items

    body.key('Txt ');
    body.ascii('TEXT');
    body.descText(psText);

    body.enumField('textGridding', 'textGridding', 'None');
    body.enumField('Ornt', 'Ornt', 'Hrzn');
    body.enumField('AntA', 'Annt', 'antiAliasSharp');
    body.longField('TextIndex', textIndex);

    body.key('EngineData');
    body.ascii('tdta');
    body.u32(engineData.length);
    body.raw(engineData);

    // warp descriptor (warpNone)
    body.u16(1); // warp_version
    body.u32(16); // warp_descriptor_version
    body.descText('');
    body.key('warp');
    body.u32(8); // 8 items

    body.enumField('warpStyle', 'warpStyle', 'warpNone');
    body.doubleField('warpValue', 0);
    body.doubleField('warpPerspective', 0);
    body.doubleField('warpPerspectiveOther', 0);
    body.enumField('warpRotate', 'Ornt', 'Hrzn');

    body.key('bounds');
    body.ascii('Objc');
    body.descText('');
    body.key('Rctn');
    body.u32(4);
    for (const edge of ['Top ', 'Left', 'Btom', 'Rght']) {
        body.key(edge);
        body.ascii('UntF');
        body.ascii('#Pxl');
        body.f64(0);
    }

    body.longField('uOrder', 0);
    body.longField('vOrder', 0);

    // left / top / right / bottom (4 x i32 = 16 zero bytes)
    body.u32(0);
    body.u32(0);
    body.u32(0);
    body.u32(0);

    const payload = body.bytes();
    const block = makeWriter();
    block.ascii('8BIM');
    block.ascii('TySh');
    block.u32(payload.length);
    block.raw(payload);
    if (payload.length % 2 === 1) block.u8(0);
    return block.bytes();
}
