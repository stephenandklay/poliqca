import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { assetUrl } from './dataset';

let topologyCache: Promise<Topology> | null = null;

/** 单例加载离线 world-coastline.topo.json，3D 球体与 2D 地图共享同一份解析结果 */
export function loadWorldTopology(): Promise<Topology> {
  if (!topologyCache) {
    topologyCache = fetch(assetUrl('data/world-coastline.topo.json')).then(async (res) => {
      if (!res.ok) throw new Error(`海岸线数据加载失败（${res.status}）`);
      return (await res.json()) as Topology;
    });
  }
  return topologyCache;
}

/** 仅包含陆地整体轮廓（用于 2D 论文地图，不绘制内部国界） */
export function getLandGeometry(topology: Topology): Feature | FeatureCollection {
  const landObject = topology.objects.land as unknown as GeometryCollection;
  return feature(topology, landObject) as unknown as Feature | FeatureCollection;
}

export interface AtlasCountryProperties {
  name?: string;
}

export type AtlasCountryFeature = Feature<Geometry, AtlasCountryProperties>;

/** 全部国家多边形（110m，离线 TopoJSON） */
export function getCountryFeatures(topology: Topology): AtlasCountryFeature[] {
  const countryObject = topology.objects.countries as unknown as GeometryCollection;
  const collection = feature(topology, countryObject) as unknown as FeatureCollection<
    Geometry,
    AtlasCountryProperties
  >;
  return collection.features;
}

/** 将项目内英文国名映射到 Natural Earth 110m 命名 */
const NATURAL_EARTH_NAME_ALIASES: Record<string, string> = {
  'United States': 'United States of America',
  Turkiye: 'Turkey',
  Czechoslovakia: 'Czechia',
};

export function toNaturalEarthName(nameEn: string): string {
  return NATURAL_EARTH_NAME_ALIASES[nameEn] ?? nameEn;
}
