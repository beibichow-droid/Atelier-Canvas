import React from 'react';
import { expect, it } from 'vitest';
import { roundedSelectOptions } from './RoundedSelect';

it('preserves dynamic option values, labels, disabled rows and empty placeholders', () => {
    const rows = <><option value="">请选择</option>{[7, 30].map(days => <option key={days} value={days} disabled={days === 30}>最近 {days} 天</option>)}{false}<option>16:9</option></>;
    expect(roundedSelectOptions(rows)).toEqual([
        { value: '', label: '请选择', disabled: undefined },
        { value: '7', label: '最近 7 天', disabled: false },
        { value: '30', label: '最近 30 天', disabled: true },
        { value: '16:9', label: '16:9', disabled: undefined },
    ]);
});
