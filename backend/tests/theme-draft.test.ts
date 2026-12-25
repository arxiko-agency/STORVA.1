import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Types } from 'mongoose';
import { StoreThemeModel } from '../src/models/StoreTheme.model';
import { liveTheme } from '../src/services/theme.service';
import { startOfIstDay } from '../src/services/today.service';

test('shoppers see the published theme, not the draft', () => {
  const theme = new StoreThemeModel({
    tenantId: new Types.ObjectId(),
    colors: { primary: '#ff0000' },
    published: { colors: { primary: '#000000' } },
  });
  assert.equal(liveTheme(theme).colors.primary, '#000000');
});

test('the day starts at midnight in India', () => {
  assert.equal(startOfIstDay(new Date('2026-12-24T20:00:00Z')).toISOString(), '2026-12-24T18:30:00.000Z');
});
