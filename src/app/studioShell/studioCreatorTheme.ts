import type { CSSProperties } from 'react';
import type { CreatorMetric } from '../../utils/creatorStats';
import { CREATOR_LIBRARY_ART } from './studioCreatorThemeLibraryArt';

export type CreatorThemeId = 'original' | 'cartoon' | 'realistic' | 'cyber' | 'minimal' | 'manga' | 'ink' | 'music'
    | 'watercolor' | 'ukiyoe' | 'papercut-red' | 'risograph' | 'art-deco' | 'blueprint'
    | 'stained-glass' | 'ascii-crt' | 'pixel-rpg' | 'paper-lantern' | 'silkscreen-poster' | 'engraving'
    | keyof typeof CREATOR_LIBRARY_ART;
export type CreatorTheme = {
    id: CreatorThemeId; name: string; description: string; edition: string; tone: 'light' | 'dark';
    bg: string; panel: string; text: string; muted: string; line: string; accent: string; soft: string;
    images: string; videos: string; tokens: string; font: string; empty?: string;
    sourceStyle?: string; radius?: number; frame?: 'paper' | 'double' | 'offset' | 'glass' | 'ruled';
};
const sans = '"Microsoft YaHei", system-ui, sans-serif';
const serif = '"Noto Serif SC", "Songti SC", SimSun, Georgia, serif';
const mono = '"Cascadia Code", Consolas, "Microsoft YaHei", monospace';
const hand = 'KaiTi, STKaiti, "Microsoft YaHei", cursive';

export const CREATOR_THEMES: readonly CreatorTheme[] = [
    { id: 'original', name: '原始', description: '熟悉的模样，专注每一次创作', edition: 'ATELIER / ORIGINAL', tone: 'dark', bg: '#19191b', panel: '#202023', text: '#f1f0ed', muted: '#a4a4a7', line: '#333336', accent: '#e9b59a', soft: '#302a27', images: '#95d8bb', videos: '#c3b1ef', tokens: '#91c4ed', font: sans },
    { id: 'cartoon', name: '奶油卡通', description: '软软的奶油色，装满奇思妙想', edition: 'LITTLE IDEAS, BIG DAYS', tone: 'light', bg: '#fff6df', panel: '#fffcf3', text: '#453526', muted: '#816952', line: '#e2ceaa', accent: '#b65036', soft: '#f9e0a6', images: '#4e8770', videos: '#b16c8c', tokens: '#538395', font: sans },
    { id: 'realistic', name: '写实光影', description: '自然光、暖石与一页创作手记', edition: 'THE LIGHT / CREATIVE JOURNAL', tone: 'light', bg: '#e9e6df', panel: '#f7f5f0', text: '#333a34', muted: '#6b7268', line: '#c9cdc1', accent: '#546650', soft: '#dce1d5', images: '#6a7e58', videos: '#90795f', tokens: '#597a86', font: serif },
    { id: 'cyber', name: '霓虹赛博', description: '电光青与信号网格，灵感已接入', edition: 'NEURAL ARCHIVE / SYSTEM ONLINE', tone: 'dark', bg: '#090f1d', panel: '#101d2c', text: '#dcf8f7', muted: '#88a9b9', line: '#234354', accent: '#6cecd7', soft: '#173936', images: '#6cecd7', videos: '#cba0ff', tokens: '#7ebeff', font: mono },
    { id: 'minimal', name: '极简留白', description: '纸白、墨黑，让作品自己说话', edition: 'LESS, BUT BETTER.', tone: 'light', bg: '#f9f9f6', panel: '#ffffff', text: '#242622', muted: '#74766f', line: '#dedfd8', accent: '#4b5940', soft: '#e9ecdf', images: '#55694b', videos: '#8b8073', tokens: '#617b7f', font: sans },
    { id: 'manga', name: '热血漫画', description: '分镜、网点与醒目的主角时刻', edition: 'MAKE IT! / CREATOR ISSUE', tone: 'light', bg: '#f4efe5', panel: '#fffdf6', text: '#252420', muted: '#706b5f', line: '#302e29', accent: '#b63e2d', soft: '#f1d14f', images: '#587857', videos: '#b76353', tokens: '#587487', font: sans, empty: '#e4ddce' },
    { id: 'ink', sourceStyle: 'ink-wash', name: '水墨国风', description: '一纸山水，一枚属于你的落款', edition: '山水之间 · 自有回响', tone: 'light', bg: '#f2ecde', panel: '#f8f3e9', text: '#333e36', muted: '#68675b', line: '#d4d0c2', accent: '#48463e', soft: '#e4ddcc', images: '#545249', videos: '#777165', tokens: '#50514a', font: serif },
    { id: 'music', name: '黑胶音乐', description: '把每一天的灵感，刻进唱片', edition: 'ATELIER RECORDS / SIDE A', tone: 'dark', bg: '#171916', panel: '#22261e', text: '#f0eedf', muted: '#a4ab98', line: '#3e4634', accent: '#d6e59e', soft: '#343e28', images: '#d6e59e', videos: '#dbaf87', tokens: '#9bc9bb', font: sans },
    { id: 'watercolor', sourceStyle: 'watercolor', name: '水彩笔刷', description: '颜料漫过纸纤维，灵感慢慢生长', edition: 'FIELD NOTES / IN WATERCOLOR', tone: 'light', bg: '#f8f3e8', panel: '#fdf9ef', text: '#3e4b45', muted: '#626e65', line: '#d9dfd1', accent: '#577d72', soft: '#e3e9d6', images: '#648979', videos: '#aa737b', tokens: '#6d819d', font: serif },
    { id: 'ukiyoe', sourceStyle: 'ukiyoe', name: '浮世绘', description: '靛蓝潮汐与木刻线条，留住此刻', edition: '浮世手帖 · 日々の創作', tone: 'light', bg: '#eee4ce', panel: '#f6edd9', text: '#203d4a', muted: '#50636b', line: '#778e92', accent: '#245b71', soft: '#d5e0da', images: '#245b71', videos: '#ad5547', tokens: '#788564', font: serif, empty: '#d7d7c8' },
    { id: 'papercut-red', sourceStyle: 'papercut-red', name: '窗花剪纸', description: '一剪一镂空，把日子剪成好风景', edition: '一纸窗花 · 万千灵感', tone: 'light', bg: '#f6edda', panel: '#fff7e7', text: '#812e28', muted: '#855747', line: '#dfb8a6', accent: '#c3312c', soft: '#f3d5c1', images: '#c3312c', videos: '#a84434', tokens: '#8e4b37', font: serif },
    { id: 'risograph', sourceStyle: 'risograph', name: '孔版印刷', description: '青与珊瑚红叠印，留下油墨温度', edition: 'DAILY IMPRESSIONS / TWO INKS', tone: 'light', bg: '#f4eee2', panel: '#fbf5e9', text: '#245a60', muted: '#536b6b', line: '#cbd8ca', accent: '#007b80', soft: '#d1e5d9', images: '#007b80', videos: '#d75a58', tokens: '#42716b', font: sans },
    { id: 'art-deco', sourceStyle: 'art-deco', name: '装饰艺术', description: '黑漆、鎏金与对称的黄金年代', edition: 'ATELIER / THE GOLDEN EDITION', tone: 'dark', bg: '#191d1c', panel: '#202825', text: '#f3e9cd', muted: '#b9ae8f', line: '#786743', accent: '#dfbd72', soft: '#393728', images: '#dfbd72', videos: '#a5ba9b', tokens: '#cd9b79', font: serif, empty: '#374037' },
    { id: 'blueprint', sourceStyle: 'blueprint', name: '工程蓝图', description: '每一笔构想，都有清晰的坐标', edition: 'ATELIER / DRAWING NO. 001', tone: 'dark', bg: '#123f66', panel: '#174971', text: '#e5f2ee', muted: '#a9cbd7', line: '#548198', accent: '#d1ece8', soft: '#2b607e', images: '#d1ece8', videos: '#b5dbe1', tokens: '#94c5d5', font: mono, empty: '#2c5d7b' },
    { id: 'stained-glass', sourceStyle: 'stained-glass', name: '彩色玻璃', description: '宝石色的光，穿过每一块灵感', edition: 'LIGHT THROUGH / THE ATELIER', tone: 'dark', bg: '#191e2b', panel: '#232a3b', text: '#efe9db', muted: '#b3b4c5', line: '#424d67', accent: '#e5bd75', soft: '#464032', images: '#7babb9', videos: '#cd8192', tokens: '#a496c8', font: serif },
    { id: 'ascii-crt', sourceStyle: 'ascii-crt', name: 'CRT 终端', description: '琥珀色字符，存档今日的灵感信号', edition: '> ATELIER.ARCHIVE / READY_', tone: 'dark', bg: '#15120c', panel: '#1c180f', text: '#f0cf86', muted: '#b09b6d', line: '#4e432a', accent: '#edbb63', soft: '#39301b', images: '#edbb63', videos: '#dab36b', tokens: '#c6a972', font: mono },
    { id: 'pixel-rpg', sourceStyle: 'pixel-rpg', name: '像素冒险', description: '存好这一关，明天继续创造', edition: 'ATELIER / SAVE YOUR ADVENTURE', tone: 'dark', bg: '#191d37', panel: '#242b4a', text: '#f7efcf', muted: '#abb4d0', line: '#7284ab', accent: '#ecd58d', soft: '#454369', images: '#81bfa0', videos: '#b597ca', tokens: '#85b2d0', font: mono, empty: '#3b4469' },
    { id: 'paper-lantern', sourceStyle: 'paper-lantern', name: '纸雕灯影', description: '层层纸影间，点亮一盏创作的灯', edition: 'LITTLE LIGHTS / LAYER BY LAYER', tone: 'dark', bg: '#152b35', panel: '#203b45', text: '#f1e6ce', muted: '#acbfbb', line: '#46646b', accent: '#e7bb78', soft: '#424938', images: '#9cbbac', videos: '#d0ac7c', tokens: '#8eafc4', font: serif },
    { id: 'silkscreen-poster', sourceStyle: 'silkscreen-poster', name: '丝印海报', description: '套色山海，下一站是新的作品', edition: 'ATELIER EXPLORERS / KEEP CREATING', tone: 'light', bg: '#f1e4c9', panel: '#fbefd8', text: '#284b4b', muted: '#626550', line: '#c7c6a8', accent: '#b44d32', soft: '#e9c290', images: '#4e7865', videos: '#b44d32', tokens: '#607c86', font: sans },
    { id: 'engraving', sourceStyle: 'engraving', name: '铜版画', description: '细密排线与压印纸，珍藏创作痕迹', edition: 'ATELIER / A STUDY IN CREATION', tone: 'light', bg: '#f1e8d2', panel: '#f8efda', text: '#30271b', muted: '#6b604b', line: '#a59a80', accent: '#69583b', soft: '#e1d4b7', images: '#69583b', videos: '#847055', tokens: '#5e6a58', font: serif, empty: '#dfd5bd' },
    { id: 'crayon-book', sourceStyle: 'crayon-book', name: '蜡笔儿童绘本', description: '蜡笔擦过纸纹，画下今天的小小想象', edition: 'A LITTLE PAGE / A BIG IDEA', tone: 'light', bg: '#f4efe3', panel: '#fcf7eb', text: '#3a3b51', muted: '#666375', line: '#d5cfbd', accent: '#9d5140', soft: '#efe0ac', images: '#537b71', videos: '#9d5140', tokens: '#68698b', font: hand, frame: 'paper', radius: 12 },
    { id: 'impasto', sourceStyle: 'impasto', name: '油画厚涂', description: '厚厚的颜料与刮刀痕，把灵感留在画布上', edition: 'COLOUR HAS WEIGHT / ATELIER', tone: 'dark', bg: '#243841', panel: '#2e464c', text: '#faedce', muted: '#bec9ba', line: '#52686a', accent: '#efbe72', soft: '#535445', images: '#b8cda3', videos: '#e4ab86', tokens: '#a9c9d5', font: serif, frame: 'paper', radius: 3 },
    { id: 'one-line', sourceStyle: 'one-line', name: '一笔画', description: '一根不断的线，连接每一次创作', edition: 'ONE LINE / MANY POSSIBILITIES', tone: 'light', bg: '#f4efe4', panel: '#faf6ed', text: '#302b25', muted: '#6c6458', line: '#d7d0c2', accent: '#46433b', soft: '#e6dfd0', images: '#555148', videos: '#777167', tokens: '#484a48', font: hand, radius: 0 },
    { id: 'whiteboard', sourceStyle: 'whiteboard', name: '白板讲解', description: '记号笔、箭头与随手写下的新点子', edition: 'THINK IT / DRAW IT / MAKE IT', tone: 'light', bg: '#f4f6f2', panel: '#ffffff', text: '#28333c', muted: '#5b6c73', line: '#d6dfdc', accent: '#295d9a', soft: '#e1ebf2', images: '#347465', videos: '#a65e43', tokens: '#295d9a', font: hand, frame: 'ruled', radius: 8 },
    { id: 'urban-sketch', sourceStyle: 'urban-sketch', name: '钢笔淡彩', description: '线条未合拢，颜色已洇进城市的一角', edition: 'ON LOCATION / CREATIVE SKETCHBOOK', tone: 'light', bg: '#f3ead8', panel: '#faf3e5', text: '#4a4035', muted: '#746350', line: '#d8cbb4', accent: '#896343', soft: '#e6dbc2', images: '#597466', videos: '#a45e4c', tokens: '#5e8090', font: hand, frame: 'paper', radius: 3 },
    { id: 'shadow-puppet', sourceStyle: 'shadow-puppet', name: '皮影戏', description: '暖灯透过雕花皮影，故事在幕布上展开', edition: '灯影之间 · 创作有声', tone: 'light', bg: '#ead5a4', panel: '#f7e6bd', text: '#553720', muted: '#775334', line: '#c4a16b', accent: '#8d3d2a', soft: '#e5bd85', images: '#647441', videos: '#9b4a32', tokens: '#576b72', font: serif, frame: 'double', radius: 2 },
    { id: 'halftone-dossier', sourceStyle: 'halftone-dossier', name: '复古半调案卷', description: '网点、档案夹与盖章确认的灵感证据', edition: 'ATELIER / CREATIVE CASE FILE', tone: 'light', bg: '#eee5ce', panel: '#faf0d9', text: '#283544', muted: '#64665f', line: '#cbc4ac', accent: '#ae4334', soft: '#edcf75', images: '#47766f', videos: '#ae4334', tokens: '#566d91', font: serif, frame: 'offset', radius: 2 },
    { id: 'woodcut', sourceStyle: 'woodcut', name: '木刻版画', description: '从深色木版中，刻出属于作品的光', edition: 'CUT INTO LIGHT / ATELIER', tone: 'light', bg: '#e9e1cc', panel: '#f6eedb', text: '#272821', muted: '#666452', line: '#b9b49e', accent: '#414239', soft: '#d7d1bb', images: '#414239', videos: '#656454', tokens: '#55574f', font: serif, frame: 'ruled', radius: 0 },
    { id: 'swiss-motion', sourceStyle: 'swiss-motion', name: '瑞士动态排版', description: '严谨网格与鲜红信号，让信息清晰有力', edition: 'ATELIER / FORM FOLLOWS IDEAS', tone: 'light', bg: '#eeede8', panel: '#ffffff', text: '#20201e', muted: '#64635d', line: '#d8d8d1', accent: '#c7302c', soft: '#efd6ce', images: '#454543', videos: '#686865', tokens: '#8c8c83', font: sans, frame: 'ruled', radius: 0 },
    { id: 'spy-titles', sourceStyle: 'spy-titles', name: '60s 间谍片头', description: '斜切色纸与剪影，灵感正在秘密行动', edition: 'THE CREATIVE AFFAIR / ATELIER', tone: 'light', bg: '#eadfca', panel: '#f6ebd4', text: '#2f2b25', muted: '#72604b', line: '#cbc0a4', accent: '#ab432b', soft: '#e4b974', images: '#4f7773', videos: '#ab432b', tokens: '#7a6846', font: sans, frame: 'offset', radius: 0 },
    { id: 'pictogram-motion', sourceStyle: 'pictogram-motion', name: '象形运动图形', description: '圆点与几何动作，组成创作的节拍', edition: 'IDEAS IN MOTION / ATELIER', tone: 'light', bg: '#e3eee6', panel: '#f4f9f1', text: '#214b43', muted: '#526e64', line: '#b9d3c3', accent: '#286c58', soft: '#cee5cd', images: '#286c58', videos: '#50876d', tokens: '#467669', font: sans, radius: 0 },
    { id: 'dataviz', sourceStyle: 'dataviz', name: '数据叙事', description: '用真实的创作数字，讲述自己的积累', edition: 'YOUR WORK / IN NUMBERS', tone: 'light', bg: '#f4efe2', panel: '#fbf7ec', text: '#323d43', muted: '#616b6c', line: '#d5dace', accent: '#3b6d8d', soft: '#dfe8e7', images: '#3b6d8d', videos: '#a64e43', tokens: '#567987', font: serif, frame: 'paper', radius: 0 },
    { id: 'iso-infographic', sourceStyle: 'iso-infographic', name: '等距信息图', description: '三面色块与指引线，搭起灵感的小系统', edition: 'BUILDING IDEAS / ISOMETRIC NOTES', tone: 'light', bg: '#edf1e9', panel: '#f9fcf4', text: '#334b4d', muted: '#5e706b', line: '#cbdad1', accent: '#397a76', soft: '#d7e8dc', images: '#528465', videos: '#af6652', tokens: '#587f9d', font: sans, radius: 8 },
    { id: 'dark-keynote', sourceStyle: 'dark-keynote', name: '暗色科技发布', description: '暗色舞台与一束聚光，作品即是主角', edition: 'THE NEXT IDEA / ATELIER', tone: 'dark', bg: '#0e1119', panel: '#191d29', text: '#eceef4', muted: '#a5adbf', line: '#353c51', accent: '#beb1ff', soft: '#333049', images: '#b3b9c8', videos: '#8e98ae', tokens: '#a5a6c1', font: sans, frame: 'glass', radius: 14 },
    { id: 'living-screencast', sourceStyle: 'living-screencast', name: '活体实机录屏', description: '让一只像素小伙伴，陪你整理灵感', edition: 'ATELIER / A LITTLE CREATIVE COMPANION', tone: 'dark', bg: '#19191b', panel: '#242427', text: '#f1f0ed', muted: '#aeaaab', line: '#414144', accent: '#e9b59a', soft: '#42352e', images: '#95d8bb', videos: '#c3b1ef', tokens: '#91c4ed', font: sans, radius: 14 },
    { id: 'hologram-hud', sourceStyle: 'hologram-hud', name: '科幻全息界面', description: '线框投影与扫描标记，解析每一道灵感', edition: 'CREATIVE SCAN / HOLOGRAPHIC ARCHIVE', tone: 'dark', bg: '#0b1920', panel: '#112630', text: '#d7f2f5', muted: '#8cb8c4', line: '#2d5665', accent: '#9addea', soft: '#20414b', images: '#83cbd8', videos: '#a5d5db', tokens: '#ebbb7f', font: mono, frame: 'double', radius: 2 },
    { id: 'rubber-hose', sourceStyle: 'rubber-hose', name: '1930s 橡皮管卡通', description: '黑白胶片里，连小物件也有好心情', edition: 'A LITTLE INK / A LOT OF CHARACTER', tone: 'light', bg: '#e5e5df', panel: '#f9f9f2', text: '#2b2b29', muted: '#62625b', line: '#bcbcb4', accent: '#3d3d39', soft: '#d4d4cb', images: '#44443f', videos: '#707068', tokens: '#55554f', font: serif, frame: 'double', radius: 22 },
    { id: 'cel-anime-80s', sourceStyle: 'cel-anime-80s', name: '80 年代赛璐璐动画', description: '手绘夜色与透光霓虹，留住城市的心跳', edition: 'ATELIER / AFTER THE CITY LIGHTS', tone: 'dark', bg: '#231e38', panel: '#302a48', text: '#f7e8d2', muted: '#c6b0c4', line: '#564565', accent: '#edacc3', soft: '#52384f', images: '#8cc9cc', videos: '#edacc3', tokens: '#d9c69b', font: sans, radius: 4 },
    { id: 'scifi-toon', sourceStyle: 'scifi-toon', name: '科幻情景喜剧卡通', description: '普通的灵感日常，也可以有奇妙的访客', edition: 'ATELIER / A VERY ORDINARY UNIVERSE', tone: 'light', bg: '#e6dfea', panel: '#f5eff8', text: '#3d304d', muted: '#6d5874', line: '#bdb0cc', accent: '#885777', soft: '#e9c8d7', images: '#5e837f', videos: '#9b607a', tokens: '#73609a', font: sans, frame: 'offset', radius: 16 },
    { id: 'midcentury-toon', sourceStyle: 'midcentury-toon', name: '50s 扁平卡通', description: '错位套色与原子星芒，轻快的复古日常', edition: 'MODERN LITTLE IDEAS / ATELIER', tone: 'light', bg: '#f1e8d5', panel: '#fff6e3', text: '#453b30', muted: '#74634d', line: '#d8c6a5', accent: '#a4543f', soft: '#ecd396', images: '#4c807b', videos: '#a4543f', tokens: '#8b7751', font: serif, frame: 'offset', radius: 10 },
    { id: 'hd-2d', sourceStyle: 'hd-2d', name: 'HD-2D', description: '微缩世界里的一束暖光，照亮像素旅人', edition: 'ATELIER / SMALL WORLDS, WARM LIGHTS', tone: 'dark', bg: '#202b39', panel: '#2c3948', text: '#f5e6c9', muted: '#bfbdad', line: '#64706d', accent: '#ecc98b', soft: '#494a3f', images: '#aac8b5', videos: '#d2ad9b', tokens: '#a2becf', font: serif, frame: 'double', radius: 3 },
    { id: 'microgame', sourceStyle: 'microgame', name: '微游戏快闪', description: '打开灵感小游戏，今天也有新招数', edition: 'MAKE SOMETHING! / ATELIER ARCADE', tone: 'dark', bg: '#302149', panel: '#44325b', text: '#fff1d5', muted: '#d4c0dd', line: '#786087', accent: '#f0ce73', soft: '#685749', images: '#8bd3c4', videos: '#e6a2b7', tokens: '#aebcf0', font: sans, frame: 'offset', radius: 12 },
    { id: 'game-show', sourceStyle: 'game-show', name: '综艺节奏扁平', description: '糖果色舞台，给每一次完成热烈的掌声', edition: 'TODAY IS YOUR SHOW / ATELIER', tone: 'light', bg: '#f4cc97', panel: '#fff1cf', text: '#4a3439', muted: '#775050', line: '#d1a479', accent: '#a03d50', soft: '#ebacac', images: '#427f75', videos: '#a03d50', tokens: '#6165a1', font: sans, frame: 'offset', radius: 18 },
    { id: 'silent-film', sourceStyle: 'silent-film', name: '1920s 默片', description: '银盐、字幕卡与一页无声的创作记忆', edition: 'ATELIER / A CREATIVE PICTURE', tone: 'dark', bg: '#272623', panel: '#33322e', text: '#eee9d9', muted: '#b8b4a5', line: '#68655a', accent: '#d3c8a9', soft: '#494438', images: '#d3c8a9', videos: '#bebbb0', tokens: '#a6aaa4', font: serif, frame: 'double', radius: 8 },
    { id: 'backrooms', sourceStyle: 'backrooms', name: '后室 / 新怪谈', description: '空旷走廊与旧录像，记录无人打扰的片刻', edition: 'ATELIER / THE QUIET ARCHIVE', tone: 'light', bg: '#d6cfad', panel: '#e8e1c2', text: '#42472f', muted: '#535a3b', line: '#b9b68f', accent: '#69743f', soft: '#c7cd9d', images: '#69743f', videos: '#8a7649', tokens: '#6a795d', font: mono, frame: 'ruled', radius: 2 },
    { id: 'brick-toy', sourceStyle: 'brick-toy', name: '积木玩具', description: '一块块拼好，灵感就有了形状', edition: 'ATELIER / ONE BRICK AT A TIME', tone: 'light', bg: '#eeece6', panel: '#fcfbf5', text: '#36434a', muted: '#596970', line: '#ccd3ce', accent: '#366a9f', soft: '#dce6ec', images: '#4d8065', videos: '#b35341', tokens: '#366a9f', font: sans, radius: 8 },
    { id: 'paper-popup', sourceStyle: 'paper-popup', name: '纸片立体书', description: '翻开这一页，让纸上的想象站起来', edition: 'OPEN A PAGE / OPEN A WORLD', tone: 'light', bg: '#ece6d5', panel: '#fbf4e4', text: '#4c3b2c', muted: '#73664c', line: '#d4c4a8', accent: '#607c55', soft: '#d9e3bc', images: '#607c55', videos: '#af7150', tokens: '#658498', font: serif, frame: 'paper', radius: 6 },
    { id: 'tilt-shift', sourceStyle: 'tilt-shift', name: '移轴微缩', description: '把城市缩进掌心，聚焦今天的作品', edition: 'ATELIER / A SMALLER POINT OF VIEW', tone: 'light', bg: '#e7ebe2', panel: '#f7f9f1', text: '#3c4b44', muted: '#59685f', line: '#cbd6c4', accent: '#4b755c', soft: '#d6e2c9', images: '#4b755c', videos: '#ab7052', tokens: '#5c829a', font: sans, radius: 10 },
    { id: 'lowpoly-island', sourceStyle: 'lowpoly-island', name: '低多边形等距', description: '柔和的几何小岛，慢慢长出新风景', edition: 'ATELIER / AN ISLAND OF IDEAS', tone: 'light', bg: '#e5edf0', panel: '#f6faf9', text: '#3c535a', muted: '#536a73', line: '#c6d9dc', accent: '#527e87', soft: '#d1e4df', images: '#638c71', videos: '#b37765', tokens: '#5b82a2', font: sans, radius: 12 },
    { id: 'glass-product', sourceStyle: 'glass-product', name: '玻璃质感产品', description: '暗场中的玻璃边缘，让光成为主角', edition: 'ATELIER / LIGHT, HELD IN FORM', tone: 'dark', bg: '#11151c', panel: '#1b232e', text: '#edf4f8', muted: '#a8bccc', line: '#41576b', accent: '#b1d5ea', soft: '#2d4557', images: '#b1d5ea', videos: '#bec9df', tokens: '#8fbacb', font: sans, frame: 'glass', radius: 18 },
];
export const CREATOR_THEME_KEY = 'qiaodoumayi_creator_theme';
export function creatorTheme(id: unknown): CreatorTheme {
    return CREATOR_THEMES.find(theme => theme.id === id) || CREATOR_THEMES[0];
}
export function readCreatorTheme(): CreatorThemeId {
    try { return creatorTheme(localStorage.getItem(CREATOR_THEME_KEY)).id; } catch { return 'original'; }
}

export const CREATOR_COLORS: Record<CreatorMetric, string[]> = {
    works: ['#292a2c', '#54403b', '#87594a', '#bf866b', '#efb798'],
    images: ['#292a2c', '#283f3b', '#34695b', '#56a48b', '#95d8bb'],
    videos: ['#292a2c', '#34314d', '#595080', '#8b79bc', '#c3b1ef'],
    tokens: ['#292a2c', '#263c52', '#345f84', '#558ebc', '#91c4ed'],
};
export function creatorThemeColors(theme: CreatorTheme, metric: CreatorMetric): string[] {
    if (theme.id === 'original') return CREATOR_COLORS[metric];
    const color = metric === 'works' ? theme.accent : theme[metric];
    const empty = theme.empty || theme.line;
    return [0, .25, .48, .73, 1].map(amount => '#' + [1, 3, 5].map(offset => {
        const base = parseInt(empty.slice(offset, offset + 2), 16), ink = parseInt(color.slice(offset, offset + 2), 16);
        return Math.round(base + (ink - base) * amount).toString(16).padStart(2, '0');
    }).join(''));
}

// Original vector artwork, shared by the profile, theme swatches and PNG renderer.
const ART: Record<CreatorThemeId, string> = {
    ...CREATOR_LIBRARY_ART,
    original: '',
    cartoon: `<g stroke="#705340" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M85 98c-30-26-52 15-25 32-34 13-20 50 9 42-5 34 36 43 46 14 20 26 53 1 34-23 33-12 25-48-7-43 7-32-35-45-45-15Z" fill="#f6c857"/><circle cx="102" cy="144" r="18" fill="#fff6df"/><path d="M96 143v3m12-3v3m-12 8q7 6 13-1" fill="none"/>
        <path d="m186 221 10-24 12 25 27 3-21 17 5 27-23-14-23 14 5-27-21-17Z" fill="#e7a190"/>
        <path d="M977 112c-5-30 40-42 52-17 22-24 50-4 44 17 35-1 41 42 9 45h-108c-33 0-32-43 3-45Z" fill="#fffdf3"/>
        <path d="m1053 215 35-44 20 60Z" fill="#99b79c"/><path d="m1088 171 20 60 24-36Z" fill="#eac98b"/>
        <path d="m170 68 5 12m-21 7 12-3m854 152 3 15m-17-6 12-3" fill="none"/>
        </g><g fill="#d4b988"><circle cx="266" cy="116" r="4"/><circle cx="957" cy="231" r="4"/><circle cx="1136" cy="76" r="3"/></g>`,
    realistic: `<defs><linearGradient id="wall" x2="1" y2="1"><stop stop-color="#c9c5b7"/><stop offset="1" stop-color="#f8f6ef"/></linearGradient><linearGradient id="light"><stop stop-color="#fffdf0" stop-opacity=".9"/><stop offset="1" stop-color="#fffdf0" stop-opacity="0"/></linearGradient><linearGradient id="vase" x2="1"><stop stop-color="#999781"/><stop offset=".4" stop-color="#d9d6c3"/><stop offset="1" stop-color="#aaa991"/></linearGradient></defs>
        <path d="M924 288V118a99 99 0 0 1 198 0v170Z" fill="url(#wall)"/><path d="m948 0-210 300h90L1038 0Zm130 0L868 300h50L1128 0Z" fill="url(#light)"/>
        <ellipse cx="1090" cy="278" rx="82" ry="10" fill="#565949" opacity=".12"/><path d="M1055 217q-14 52 7 63h52q23-11 7-63Z" fill="url(#vase)"/><path d="M1089 223q-12-84 17-146m-17 132q-28-27-53-27m55-16q31-17 45-42" stroke="#64705a" stroke-width="3" fill="none"/>
        <g fill="#7a8768"><ellipse cx="1107" cy="117" rx="9" ry="26" transform="rotate(24 1107 117)"/><ellipse cx="1081" cy="155" rx="10" ry="25" transform="rotate(-32 1081 155)"/><ellipse cx="1127" cy="149" rx="9" ry="25" transform="rotate(43 1127 149)"/><ellipse cx="1053" cy="185" rx="9" ry="23" transform="rotate(-57 1053 185)"/></g>
        <path d="m14 29 181 271H77L0 186V29Z" fill="#c8c6b7" opacity=".3"/>`,
    cyber: `<defs><pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0v32" fill="none" stroke="#234354" stroke-width=".6"/></pattern><linearGradient id="fade"><stop stop-color="#6cecd7" stop-opacity="0"/><stop offset="1" stop-color="#6cecd7" stop-opacity=".13"/></linearGradient></defs>
        <rect width="1200" height="300" fill="url(#grid)"/><path d="m825 300 140-150h235v150Z" fill="url(#fade)"/>
        <g fill="none" stroke="#6cecd7" stroke-width="1.5" opacity=".65"><path d="M26 70V26h100m948 0h100v44M26 230v44h100m948 0h100v-44M920 116h78l22-22h113M86 176h80l30 30h64"/><circle cx="1060" cy="177" r="66"/><circle cx="1060" cy="177" r="49" stroke-dasharray="6 10"/><path d="m1060 110 57 99h-114Zm0 0v130m-65-63h130"/></g>
        <g fill="#cba0ff"><rect x="84" y="92" width="42" height="4"/><rect x="84" y="105" width="20" height="4"/><circle cx="920" cy="116" r="3"/></g>`,
    minimal: `<path d="M34 263h1132" stroke="#dedfd8"/><circle cx="1050" cy="142" r="64" fill="none" stroke="#dedfd8"/><path d="M985 142h130M1050 78v128" stroke="#b8beb0"/><rect x="68" y="76" width="18" height="18" fill="#4b5940"/><path d="M68 112h110M68 123h72" stroke="#d1d4cb" stroke-width="3"/>`,
    manga: `<defs><pattern id="dots" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.4" fill="#252420" opacity=".2"/></pattern></defs><path d="M0 0h227L82 300H0ZM985 0h215v300H1115Z" fill="url(#dots)"/>
        <g stroke="#252420" stroke-width="2.5"><path d="m990 90 15-41 24 25 32-31 10 40 45-5-18 37 36 19-40 19 14 39-41-8-15 41-27-34-36 18 4-44-44-8 29-30-29-28Z" fill="#f1d14f"/><path d="m1147 25-43 32m70 34-42 11m39 98-35-19M50 48l111 48M28 139l119 6M72 247l89-57" fill="none"/></g><path d="m1021 103 28-8-7 40-20 5Zm0 45 17-4-3 15-17 4Z" fill="#252420"/>`,
    ink: `<defs><linearGradient id="mist" x2="0" y2="1"><stop stop-color="#57554b" stop-opacity=".35"/><stop offset="1" stop-color="#57554b" stop-opacity="0"/></linearGradient><linearGradient id="near" x2="0" y2="1"><stop stop-color="#35352f" stop-opacity=".42"/><stop offset="1" stop-color="#35352f" stop-opacity="0"/></linearGradient></defs>
        <path d="M0 253 32 222 51 227 111 142 134 159 172 116 197 155 236 176 286 232 342 263v37H0Z" fill="url(#mist)"/><path d="m0 274 75-54 22 11 33-44 55 58 44-12 78 67H0Z" fill="url(#near)"/>
        <path d="m791 297 72-90 28 25 40-77 28 21 44-84 32 37 39-51 34 56 24-10 68 93v83Z" fill="url(#mist)"/><path d="m958 300 47-83 20 10 54-85 30 50 21-5 70 79v34Z" fill="url(#near)"/>
        <g stroke="#555349" opacity=".5" fill="none"><path d="m96 260 20-2m11 10 40-2m-13 18 99-3m795-57 52-92-21 9m16 0-2-15m-20 48 17-5m-25 20 12-2"/><path d="m821 106 8-3 7 4m16-19 9-3 8 5"/></g>
        <g transform="translate(1110 55) rotate(3)"><rect width="31" height="39" rx="2" fill="#b02e22" opacity=".84"/><path d="M7 8v24m6-24v9h11m-6-9v24m-5-9H8m5 7h11M8 6h15" fill="none" stroke="#f2ecde" stroke-width="2"/></g>`,
    music: `<defs><radialGradient id="record"><stop stop-color="#3c4334"/><stop offset=".32" stop-color="#131610"/><stop offset=".7" stop-color="#333a2b"/><stop offset="1" stop-color="#0e110c"/></radialGradient></defs>
        <circle cx="1046" cy="147" r="129" fill="url(#record)"/><g fill="none" stroke="#606b49" opacity=".26">${[65, 74, 84, 95, 106, 117].map(r => `<circle cx="1046" cy="147" r="${r}"/>`).join('')}</g><circle cx="1046" cy="147" r="43" fill="#c5d292"/><circle cx="1046" cy="147" r="6" fill="#171916"/><path d="m1017 137 50-13m-50 20 50-13m-28 38h23" stroke="#67734c" stroke-width="2"/>
        <g fill="#d6e59e" opacity=".45">${[18, 38, 67, 42, 94, 65, 117, 77, 42, 61, 27].map((h, i) => `<rect x="${52 + i * 12}" y="${190 - h / 2}" width="5" height="${h}" rx="2"/>`).join('')}</g>`,
    // Static interpretations of lemo-opuscar's STYLE guides; all motifs are original.
    watercolor: `<defs><filter id="wet" x="-15%" y="-15%" width="130%" height="130%"><feTurbulence type="fractalNoise" baseFrequency=".045" numOctaves="3" seed="7" result="grain"/><feDisplacementMap in="SourceGraphic" in2="grain" scale="7"/></filter></defs>
        <g filter="url(#wet)"><path d="M891 248q-32-106 60-157t173 15q53 80-35 129t-198 13Z" fill="#84a997" opacity=".18"/><path d="M935 247q26-72 61-110t72-61q-21 32-44 67t-83 111Z" fill="#557c71" opacity=".65"/>
        <path d="M1000 162q-64 4-74-48 41-18 74 48Zm24-34q-25-54 1-84 39 24-1 84Zm-4 1q55-59 94-28-10 42-94 28Zm-48 70q-71 13-74-24 47-26 74 24Zm30-31q57-36 90-6-28 36-90 6Z" fill="#769b75" opacity=".48"/>
        <path d="M999 160q-50-8-64-39m63 45q-37 38-57 80m80-120q7-33 5-65m-7 69q45-22 79-23" fill="none" stroke="#f8f3e8" stroke-width="2" opacity=".8"/>
        <path d="M1093 223q-28-34 8-46 28-4 23 21 32 8 14 30-31 9-45-5Z" fill="#bd8588" opacity=".45"/><path d="M1103 218q-22-25 2-33m7 12q16 14 10 24" fill="none" stroke="#bd8588" stroke-width="5" opacity=".35"/>
        <path d="M66 111q28-49 86-19t40 83q-10 40-77 32t-49-96Z" fill="#a5b9c0" opacity=".22"/><path d="M109 235q19-75 54-110-43 24-51 55-38-44-45-16 4 39 45 27Z" fill="#829d87" opacity=".48"/></g>
        <g fill="#577d72" opacity=".22"><circle cx="927" cy="69" r="3"/><circle cx="1139" cy="254" r="2"/><circle cx="1160" cy="168" r="4"/><circle cx="202" cy="84" r="2"/></g>`,
    ukiyoe: `<defs><linearGradient id="bokashi" x2="0" y2="1"><stop stop-color="#90b0b6"/><stop offset="1" stop-color="#eee4ce"/></linearGradient><pattern id="wood" width="37" height="17" patternUnits="userSpaceOnUse"><path d="M0 5q10-4 20 0t17 0M3 13q15-3 31 1" fill="none" stroke="#284e5b" stroke-width=".6" opacity=".15"/></pattern></defs>
        <path d="M874 37h276v238H874Z" fill="url(#bokashi)"/><circle cx="1097" cy="85" r="26" fill="#ba6451"/><path d="M844 221q101-110 207-38t141 37v67H844Z" fill="#e4d8b9" stroke="#284e5b" stroke-width="2"/>
        <path d="M842 242q103-96 207-29t145 33v40H842Z" fill="#6f9b9e" stroke="#284e5b" stroke-width="2"/><path d="M855 272q81-72 168-21t160 25v20H855Z" fill="#2d5c72"/>
        <g fill="none" stroke="#eee4ce" stroke-width="2"><path d="M883 244q66-55 129-21m-109 26q48-33 87-20m50 14q53 31 114 19m-222 23q52-30 84-5"/></g>
        <path d="m950 170 69 17 29-10-52-17Z" fill="#eee4ce" stroke="#284e5b" stroke-width="2"/><path d="m996 160 6-38m-6 14-25 24" stroke="#284e5b" stroke-width="2"/><path d="M874 37h276v250H874Z" fill="url(#wood)"/>
        <g fill="none" stroke="#284e5b"><path d="M54 267q72-49 92-184m-30 111 53-59m-38 5-51-24m22 111 64-10" stroke-width="3"/><path d="m68 117 24-17 25 12 29-16m-47 117 27-17 31 9 25-13m-34-57 10-19 18-8" stroke-width="7"/></g>
        <rect x="1106" y="112" width="32" height="60" fill="#eee4ce" stroke="#284e5b"/><path d="M1115 124h14m-14 10h14m-8-15v21m-7 10h14m-14 8h14" stroke="#284e5b" stroke-width="2"/>`,
    'papercut-red': `<defs><mask id="cut"><circle r="112" fill="white"/><circle r="12" fill="black"/>${Array.from({ length: 8 }, (_, i) => `<g transform="rotate(${i * 45})"><path d="M-9-92Q-34-56 0-29Q34-56 9-92L0-81Z" fill="black"/><path d="m-10-107 10 9 10-9Z" fill="black"/><path d="m-26-23 4 12-11 7-13-12Z" fill="black"/></g>`).join('')}</mask></defs>
        <g fill="#c3312c"><g transform="translate(1048 158)"><circle r="112" mask="url(#cut)"/><path fill-rule="evenodd" d="M-125-125H125V125H-125ZM-119-119V119H119V-119Z"/><path d="m-126-98 28-28h-28Zm252 0-28-28h28ZM-126 98l28 28h-28Zm252 0-28 28h28Z"/></g>
        <g transform="translate(139 159) rotate(15) scale(.66)"><circle r="112" mask="url(#cut)"/><path fill-rule="evenodd" d="M-125-125H125V125H-125ZM-119-119V119H119V-119Z"/></g></g>`,
    risograph: `<defs><pattern id="riso" width="7" height="9" patternUnits="userSpaceOnUse"><circle cx="2" cy="3" r=".8" fill="#f4eee2"/><path d="m5 7 1-2" stroke="#f4eee2" stroke-width=".6"/></pattern></defs>
        <g style="isolation:isolate"><circle cx="1050" cy="132" r="88" fill="#ee7972"/><path d="M944 76h88v170h-88Zm67 103h118v67h-118Z" fill="#00838a" opacity=".87" style="mix-blend-mode:multiply"/><path d="m1087 103 64 90h-128Z" fill="#00838a" opacity=".58" style="mix-blend-mode:multiply"/>
        <path d="M941 76h3v170h-3m-851-36 75-135 53 160Z" fill="#ee7972" opacity=".9"/><circle cx="116" cy="155" r="48" fill="#00838a" opacity=".8" style="mix-blend-mode:multiply"/></g>
        <path d="M50 44h196v220H50Zm867-20h302v252H867Z" fill="url(#riso)"/><g stroke="#00838a" stroke-width="1"><path d="M910 55h18m-9-9v18m213 195h18m-9-9v18M54 261h23m-11-11v22"/></g>`,
    'art-deco': `<defs><linearGradient id="gold"><stop stop-color="#796039"/><stop offset=".27" stop-color="#c5a361"/><stop offset=".49" stop-color="#f1d99b"/><stop offset=".55" stop-color="#d6b673"/><stop offset="1" stop-color="#876d3f"/></linearGradient></defs>
        <g fill="none" stroke="url(#gold)"><path d="M864 275V116l38-38V47h38V27h205v248Z" stroke-width="3"/><path d="M873 268V119l37-37V55h38V35h189v233Z"/><path d="M936 268V129l107-83 84 83v139Z" stroke-width="2"/>
        ${Array.from({ length: 9 }, (_, i) => `<path d="m1043 220 ${-99 + i * 24} ${-80 - Math.abs(i - 4) * 12}" stroke-width="1.5"/>`).join('')}
        <path d="m978 268 65-48 65 48m-108 0 43-32 43 32m-64 0 21-16 21 16" stroke-width="2"/>
        <path d="M32 255h160V85l-80-52-80 52Zm8-7V89l72-47 72 47v159M50 98l62-44 62 44M62 118l50-43 50 43" opacity=".65"/></g>
        <path d="m1043 77 12 35-12 32-12-32Z" fill="#8caa91"/><path d="m112 128 13 36-13 35-13-35Z" fill="url(#gold)"/>`,
    blueprint: `<defs><pattern id="draft-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0v20" fill="none" stroke="#b5dbe1" stroke-width=".4" opacity=".18"/></pattern><marker id="arrow" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="m1 4 6-3v6Z" fill="#d1ece8"/></marker></defs>
        <rect width="1200" height="300" fill="url(#draft-grid)"/><g fill="none" stroke="#d1ece8"><path d="M927 94h178v143H927Z" stroke-width="2"/><path d="M940 107h63v48h-63Zm80 0h71v114h-71Zm-80 65h63v49h-63Z"/><circle cx="1055" cy="164" r="25" stroke-width="1.5"/>
        <path d="M1016 58v205m-105-97h217" stroke-dasharray="13 4 2 4" stroke-width=".7"/><path d="M928 67h177M1140 94v143" marker-start="url(#arrow)" marker-end="url(#arrow)" stroke-width=".7"/><path d="M927 57v28m178-28v28m18 9h29m-29 143h29M870 275h294v-24H870Z" stroke-width=".6"/>
        <circle cx="887" cy="133" r="13"/><path d="m900 133 27 10M68 102h122v108H68Zm0 0 29-23h122v108l-29 23m0-108 29-23m-29 23v108m-122-17 29-24h122m-122-90v108" stroke-width="1.2"/></g>
        <g fill="#d1ece8" font-family="Consolas,monospace" font-size="10"><text x="985" y="59">178.00</text><text x="881" y="137">01</text><text x="881" y="268">PLAN A / SCALE 1:1</text><text x="68" y="242">ISOMETRIC VIEW</text></g>`,
    'stained-glass': `<defs><linearGradient id="glass-blue" x2=".8" y2="1"><stop stop-color="#3a6095"/><stop offset=".46" stop-color="#87b6c3"/><stop offset=".6" stop-color="#567a9e"/><stop offset="1" stop-color="#304b78"/></linearGradient><linearGradient id="glass-red" x2=".5" y2="1"><stop stop-color="#7d3b55"/><stop offset=".45" stop-color="#d28083"/><stop offset="1" stop-color="#913e5f"/></linearGradient><linearGradient id="glass-gold" x2=".8" y2="1"><stop stop-color="#ae8749"/><stop offset=".4" stop-color="#f2d49b"/><stop offset="1" stop-color="#b99156"/></linearGradient></defs>
        <g transform="translate(935 27)" stroke="#141e2b" stroke-width="4" stroke-linejoin="round"><path d="M0 242V97a97 97 0 0 1 194 0v145Z" fill="url(#glass-blue)"/><path d="M97 0v242M0 99h194M0 171h194" fill="none"/>
        <path d="m97 21 32 76-32 66-32-66Z" fill="url(#glass-gold)"/><path d="M65 97Q2 79 20 52q48-1 45 45Zm64 0q63-18 45-45-48-1-45 45Z" fill="url(#glass-red)"/>
        <path d="M97 163q-69-76-76-26 16 57 76 26Zm0 0q69-76 76-26-16 57-76 26Z" fill="url(#glass-red)"/><path d="m97 163-51 79H148Z" fill="url(#glass-gold)"/>
        <path d="m0 99 21 38M194 99l-21 38M0 242l46-71m148 71-46-71" fill="none"/></g>
        <path d="M927 274V123a105 105 0 0 1 210 0v151" fill="none" stroke="#697088" stroke-width="4"/><path d="m88 76 55-31 55 31v150l-55 30-55-30Z" fill="url(#glass-blue)" stroke="#101824" stroke-width="5" opacity=".55"/><path d="m88 76 110 150m0-150L88 226m55-181v211" stroke="#141e2b" stroke-width="5"/>`,
    'ascii-crt': `<g font-family="Consolas,monospace" font-size="15" fill="#edbb63" xml:space="preserve"><text x="866" y="64">+-----------------------------+</text><text x="866" y="87">|       .: ARCHIVE :.          |</text><text x="866" y="110">|      .#####.                |</text><text x="866" y="133">|    .##++=++##.   [ SAVE ]    |</text><text x="866" y="156">|    ##+.....+##   [ IDEA ]    |</text><text x="866" y="179">|     '##+++##'               |</text><text x="866" y="202">|       '###'     &gt;&gt; READY_   |</text><text x="866" y="225">+-----------------------------+</text><text x="866" y="252" opacity=".5">... .::. ... .::. ... .::.</text>
        <text x="42" y="104" opacity=".55">[ 01 ]</text><text x="42" y="129" opacity=".45">|#.......|</text><text x="42" y="154" opacity=".6">|####....|</text><text x="42" y="179" opacity=".8">|#######.|</text><text x="42" y="218" opacity=".6">&gt; create_</text></g>`,
    'pixel-rpg': `<g shape-rendering="crispEdges"><path d="M888 224h24v-24h40v-24h72v24h72v24h56v40H888Z" fill="#577c81"/><path d="M888 232h24v-24h40v-24h72v24h72v24h56v40H888Z" fill="#354960"/>
        <path d="M944 260v-40h48v-24h56v24h32v40Z" fill="#29324f"/><path d="M992 204h56v8h-56Zm-32 24h40v8h-40Zm72 16h32v8h-32Z" fill="#728baa"/>
        <path d="M1008 76h32v16h16v56h-16v24h-32v-24h-16V92h16Z" fill="#88c1c5"/><path d="M1008 92h16v64h-16v-16h-8v-32h8Z" fill="#d7e7c2"/><path d="M1024 92h16v56h-16Z" fill="#508d9a"/>
        <path d="M912 108h8v-8h8v8h8v8h-8v8h-8v-8h-8Zm184 59h8v-8h8v8h8v8h-8v8h-8v-8h-8Z" fill="#ecd58d"/>
        <path d="M68 220h152v16H68Zm24-16h24v-24H92Zm96-32h24v-24h-24Z" fill="#577c81"/><path d="M140 180v-72h40v72Z" fill="#d6c17f"/><path d="M132 116h8v56h-8Zm48 0h8v56h-8Zm-32-16h24v8h-24Zm0 80h24v8h-24Z" fill="#a78461"/><path d="M156 116h8v40h-8Z" fill="#f6e3a4"/>
        ${Array.from({ length: 14 }, (_, i) => `<rect x="${884 + i * 20}" y="${280 + i % 2 * 4}" width="4" height="4" fill="#728baa"/>`).join('')}</g>`,
    'paper-lantern': `<defs><filter id="layer" x="-15%" y="-15%" width="130%" height="135%"><feDropShadow dx="0" dy="4" stdDeviation="3" flood-color="#071923" flood-opacity=".65"/></filter><radialGradient id="lamp"><stop stop-color="#fff1b3"/><stop offset=".35" stop-color="#e9c990"/><stop offset="1" stop-color="#648e91"/></radialGradient></defs>
        <g transform="translate(872 18)"><rect width="290" height="264" rx="9" fill="#142932"/><rect x="10" y="10" width="270" height="244" rx="6" fill="url(#lamp)"/>
        <g filter="url(#layer)"><path d="M10 188Q65 106 127 180T280 137v117H10Z" fill="#739d99"/><path d="M10 210Q72 155 119 204t161-33v83H10Z" fill="#557e80"/><path d="M10 225q76-62 139-13t131-2v44H10Z" fill="#3e656e"/></g>
        <circle cx="192" cy="78" r="27" fill="#ffe9aa"/><g filter="url(#layer)"><path fill-rule="evenodd" d="M10 10H280V254H10ZM30 32q47-3 59 14-32 65-37 165 96 28 198-3l-5-166q-28 15-49-10Z" fill="#2e515e"/>
        <path d="M10 10h29v244H10Zm249 0h21v244h-21M10 244q90-33 153-1t117-19v30H10Z" fill="#203e4c"/><path d="M48 216 73 133 63 210m167 2 14-107 9 122" fill="#173441"/></g>
        <path d="M74 232v-23l15-14 15 14v23Z" fill="#182e38"/><path d="M84 217h9v12h-9Z" fill="#efcf92"/><path d="M11 254V11h269" fill="none" stroke="#c4b990" stroke-opacity=".4"/></g>
        <g fill="#315766"><path d="M31 266 88 117l56 149Zm66 0 66-211 67 211Z"/><path d="M91 266 131 171l46 95Z" fill="#426977"/></g>`,
    'silkscreen-poster': `<g><path d="M869 30h289v243H869Z" fill="#e3b475"/><path d="M869 89h289v59H869Z" fill="#cf8c57"/><circle cx="1087" cy="88" r="34" fill="#f5dd9a"/>
        <path d="m869 191 53-67 36 42 49-71 65 89 41-35 45 38v86H869Z" fill="#718e7f"/><path d="m868 221 70-60 45 60 47-31 72 43 57-17v58H868Z" fill="#3e7067"/><path d="m873 259 86-53 51 47 62-25 81 29v20H873Z" fill="#284b4b"/>
        <path d="m988 274 41-35-17-25 24-27-13 29 19 25-26 33Z" fill="#f1e4c9"/><path d="M870 31h289v243h-4V35H870Z" fill="#f1e4c9"/><path d="M881 40h265v225H881Z" fill="none" stroke="#f1e4c9" stroke-width="2"/>
        <path d="M54 174 120 86l77 98v61H54Z" fill="#718e7f"/><path d="m42 230 66-66 28 37 42-28 44 71H42Z" fill="#284b4b"/><circle cx="183" cy="76" r="20" fill="#b44d32"/></g>`,
    engraving: `<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(28)"><path d="M0 0 1 6 2 0Z" fill="#30271b"/></pattern></defs>
        <g fill="none" stroke="#30271b"><path d="M853 24h309v254H853Zm5 5h299v244H858" stroke-width=".8"/><path d="M1028 243q-35-44-31-90t50-90M999 188q-33-5-59-42m56 22q35 0 71-43" stroke-width="1.2"/>
        <path d="M996 169q-73-1-66-48 55-8 66 48Zm8-46q-22-71 26-86 35 43-26 86Zm1 39q28-68 78-52-4 45-78 52Z" stroke-width="1"/></g>
        <g fill="#30271b">${Array.from({ length: 12 }, (_, i) => `<path d="M${997 - i * 3} ${166 - i * 2}Q${943 - i} ${136 - i} ${935 + i * 3} ${123 + i}Q${953 - i} ${142 - i} ${997 - i * 3} ${166 - i * 2}Z"/><path d="M${1009 + i * 4} ${158 - i * 2}Q${1069 - i} ${135 - i} ${1077 - i * 3} ${114 + i}Q${1067 - i} ${132 - i} ${1009 + i * 4} ${158 - i * 2}Z"/><path d="M${1006 + i} ${115 - i * 5}Q${1044 - i} ${80 - i * 2} ${1027 - i} ${42 + i * 3}Q${1038 - i} ${80 - i * 2} ${1006 + i} ${115 - i * 5}Z"/>`).join('')}</g>
        <g fill="none" stroke="#30271b" stroke-width=".7"><path d="m941 119-33-31h-18m149-42 39-8h18m-44 98 39 58h18"/><circle cx="880" cy="88" r="10"/><circle cx="1116" cy="38" r="10"/><circle cx="1120" cy="194" r="10"/>
        <path d="M66 214q6-113 114-139-12 117-114 139Zm0 0 96-114M85 187l-3-47m20 27 48-8m-30-18-2-37"/></g>
        <path d="M70 209q9-86 62-117-12 75-62 117Z" fill="url(#hatch)" opacity=".6"/><g fill="#30271b" font-family="Georgia,serif" font-size="10"><text x="877" y="92">1</text><text x="1113" y="42">2</text><text x="1117" y="198">3</text><text x="886" y="261" letter-spacing="3">STUDIES IN GROWTH</text></g>`,
};
const artworkUrls = new Map<CreatorThemeId, string>();
export function creatorThemeArtwork(id: CreatorThemeId): string {
    let url = artworkUrls.get(id);
    if (!url) {
        url = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="300" viewBox="0 0 1200 300">${ART[id]}</svg>`)}`;
        artworkUrls.set(id, url);
    }
    return url;
}
export function creatorThemeStyle(theme: CreatorTheme): CSSProperties {
    return {
        '--creator-bg': theme.bg, '--creator-panel': theme.panel, '--creator-text': theme.text,
        '--creator-muted': theme.muted, '--creator-line': theme.line, '--creator-accent': theme.accent,
        '--creator-soft': theme.soft, '--creator-images': theme.images, '--creator-videos': theme.videos,
        '--creator-tokens': theme.tokens, '--creator-font': theme.font,
        '--creator-radius': `${theme.radius ?? 15}px`,
        '--creator-frame-ink': theme.tone === 'dark' ? theme.bg : theme.text,
        '--creator-art': `url("${creatorThemeArtwork(theme.id)}")`,
        colorScheme: theme.tone,
    } as CSSProperties;
}
