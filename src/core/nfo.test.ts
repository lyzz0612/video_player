import { describe, expect, it } from 'vitest';

import { parseNfo } from './nfo';

const KODI_NFO = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<movie>
  <title>SSIS-001 示例标题</title>
  <originaltitle>サンプル</originaltitle>
  <num>SSIS-001</num>
  <plot><![CDATA[第一行
第二行]]></plot>
  <premiered>2021-02-19</premiered>
  <runtime>120</runtime>
  <studio>S1</studio>
  <rating>8.5</rating>
  <genre>剧情</genre>
  <genre>单体作品</genre>
  <tag>中文字幕</tag>
  <set><name>示例系列</name></set>
  <director>导演甲</director>
  <actor><name>演员甲</name><role>主演</role><thumb>https://img/a.jpg</thumb></actor>
  <actor><name>演员乙</name></actor>
  <thumb aspect="poster">poster.jpg</thumb>
  <fanart><thumb>fanart.jpg</thumb></fanart>
</movie>`;

describe('parseNfo', () => {
  it('读取 Kodi movie NFO 的常用字段', () => {
    const nfo = parseNfo(KODI_NFO);

    expect(nfo).not.toBeNull();
    expect(nfo?.title).toBe('SSIS-001 示例标题');
    expect(nfo?.code).toBe('SSIS-001');
    expect(nfo?.plot).toBe('第一行\n第二行');
    expect(nfo?.releaseDate).toBe('2021-02-19');
    expect(nfo?.runtimeMin).toBe(120);
    expect(nfo?.studio).toBe('S1');
    expect(nfo?.genres).toEqual(['剧情', '单体作品']);
    expect(nfo?.tags).toEqual(['中文字幕']);
    expect(nfo?.sets).toEqual(['示例系列']);
    expect(nfo?.directors).toEqual(['导演甲']);
    expect(nfo?.actors.map((actor) => actor.name)).toEqual(['演员甲', '演员乙']);
    expect(nfo?.actors[0].thumb).toBe('https://img/a.jpg');
    expect(nfo?.poster).toBe('poster.jpg');
    expect(nfo?.fanart).toBe('fanart.jpg');
  });

  it('兼容旧格式与 uniqueid 番号', () => {
    const nfo = parseNfo(`<movie>
      <title>t</title>
      <uniqueid type="num" default="true">ABP-123</uniqueid>
      <set>旧系列</set>
      <year>2019</year>
      <actor><name>单个演员</name></actor>
    </movie>`);

    expect(nfo?.code).toBe('ABP-123');
    expect(nfo?.sets).toEqual(['旧系列']);
    expect(nfo?.releaseDate).toBe('2019-01-01');
    expect(nfo?.actors).toHaveLength(1);
  });

  it('非影片 NFO 或损坏内容返回 null', () => {
    expect(parseNfo('<tvshow><title>x</title></tvshow>')).toBeNull();
    expect(parseNfo('not xml at all')).toBeNull();
  });
});
