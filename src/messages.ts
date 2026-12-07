import type {Problem} from './document.ts';

export type Locale = 'en' | 'ja';

const en = {
    category: 'Actor state',
    state: 'actor state [NAME]',
    files: 'keep the actor state files in this project',
    x: 'x [X]',
    y: 'y [Y]',
    direction: 'direction [DIRECTION]',
    size: 'size [SIZE] %',
    visible: 'visible [VISIBLE]',
    draggable: 'draggable [DRAGGABLE]',
    rotationStyle: 'rotation style [STYLE]',
    costume: 'costume [COSTUME]',
    volume: 'volume [VOLUME] %',
    layer: 'layer [WHERE] [SPRITE]',
    front: 'in front of all',
    back: 'behind all',
    above: 'just above sprite',
    below: 'just below sprite',
    variable: 'variable [VARIABLE] = [VALUE]',
    list: 'list [LIST] = [ITEMS]',
    save: 'save the state of [SPRITE] to [KIND] [NAME]',
    apply: 'apply the state of [KIND] [NAME] to [SPRITE]',
    exists: '[KIND] [NAME] exists?',
    lastOk: 'last state operation worked?',
    lastError: 'why the last state operation failed',
    file: 'file',
    hat: 'hat',
    myself: 'myself',
    shown: 'shown',
    hidden: 'hidden',
    yes: 'yes',
    no: 'no',
    allAround: 'all around',
    leftRight: 'left-right',
    dontRotate: "don't rotate",
    hatsLabel: 'State blocks: put them under the hat',
    problem: {
        yaml: 'the YAML cannot be read ({detail})',
        schema: '{path} is not valid ({detail})',
        'not-found': 'there is no state named {name}',
        'invalid-name': 'the name {name} cannot be a file name',
        'no-sprite': 'there is no sprite named {name}',
        stage: 'the stage is not an actor',
        costume: 'the sprite has no costume named {name}',
        variable: 'the sprite has no variable of its own named {name}',
        list: 'the sprite has no list of its own named {name}',
        layer: 'there is no other sprite named {name} to place this one next to',
        'duplicate-hat': 'there are two hats named {name}',
        'hat-item': 'the hat holds a block that is not a state item, or the same item twice ({detail})',
        'hat-value': 'an item under the hat has no value or a value that cannot be read ({path})'
    } satisfies Record<Problem['code'], string>
};

const ja: typeof en = {
    category: 'アクターの状態',
    state: 'アクターの状態 [NAME]',
    files: 'アクターの状態のファイルを作品に残す',
    x: 'x座標 [X]',
    y: 'y座標 [Y]',
    direction: '向き [DIRECTION]',
    size: '大きさ [SIZE] %',
    visible: '表示 [VISIBLE]',
    draggable: 'ドラッグ [DRAGGABLE]',
    rotationStyle: '回転方法 [STYLE]',
    costume: 'コスチューム [COSTUME]',
    volume: '音量 [VOLUME] %',
    layer: '重なり順 [WHERE] [SPRITE]',
    front: '最前面',
    back: '最背面',
    above: '次のスプライトのすぐ上',
    below: '次のスプライトのすぐ下',
    variable: '変数 [VARIABLE] = [VALUE]',
    list: 'リスト [LIST] = [ITEMS]',
    save: '[SPRITE] の状態を [KIND] [NAME] に保存する',
    apply: '[KIND] [NAME] の状態を [SPRITE] に適用する',
    exists: '[KIND] [NAME] がある',
    lastOk: '最後の状態の操作に成功した',
    lastError: '最後の状態の操作に失敗した理由',
    file: 'ファイル',
    hat: 'ハット',
    myself: '自分自身',
    shown: '表示する',
    hidden: '隠す',
    yes: 'できる',
    no: 'できない',
    allAround: '自由に回転',
    leftRight: '左右のみ',
    dontRotate: '回転しない',
    hatsLabel: '状態のブロック：ハットの下に並べる',
    problem: {
        yaml: 'YAML として読めません（{detail}）',
        schema: '{path} が正しくありません（{detail}）',
        'not-found': '{name} という状態はありません',
        'invalid-name': '{name} はファイル名に使えません',
        'no-sprite': '{name} というスプライトはありません',
        stage: 'ステージはアクターではありません',
        costume: 'このスプライトには {name} というコスチュームがありません',
        variable: 'このスプライトには {name} という自分の変数がありません',
        list: 'このスプライトには {name} という自分のリストがありません',
        layer: '重なり順の基準にする {name} という別のスプライトがありません',
        'duplicate-hat': '{name} という名前のハットが2つあります',
        'hat-item': 'ハットの下に、状態の項目でないブロックか、同じ項目が2つあります（{detail}）',
        'hat-value': 'ハットの下の項目に、値がないか、読めない値があります（{path}）'
    }
};

export const messages = (locale: string) => (locale.startsWith('ja') ? ja : en);

/** Describes problems in the locale, one sentence each. */
export function describe(problems: Problem[], locale: string): string {
    const table = messages(locale).problem;
    return problems.map(problem => table[problem.code].replace(/\{(\w+)\}/g, (_, key: keyof Problem) =>
        String(problem[key] ?? ''))).join(locale.startsWith('ja') ? '。' : '; ');
}
