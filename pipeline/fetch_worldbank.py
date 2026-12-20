#!/usr/bin/env python3
"""
PoliQCA Data Pipeline: Fetch & clean 36-country green transition indicators
from the World Bank Open Data API (WDI + WGI) and output a self-contained
offline snapshot JSON (`public/data/policy_snapshot.json`).

Usage:
    pip install requests
    python pipeline/fetch_worldbank.py
"""

from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

# Output path relative to repository root
ROOT_DIR = Path(__file__).resolve().parent.parent
OUTPUT_PATH = ROOT_DIR / "public" / "data" / "policy_snapshot.json"

WB_API_BASE = "https://api.worldbank.org/v2"
DATA360_API_BASE = "https://data360api.worldbank.org/data360/data"
DATE_RANGE = "2018:2025"
USER_AGENT = "PoliQCA-Research-Pipeline/1.0 (Open-Source Academic QCA Tool)"

# Indicator definitions (WGI indicators require source=75 on the legacy v2 API).
# `data360_code` mirrors each series on the official World Bank Data360 API and is
# used as an automatic fallback when the legacy v2 API is unreachable/rate-limited.
INDICATORS: dict[str, dict[str, Any]] = {
    "co2_per_gdp": {
        "code": "EN.ATM.CO2E.PP.GD.KD",
        "data360_code": "WB_WDI_EN_GHG_CO2_RT_GDP_PP_KD",
        "name_zh": "单位GDP碳排放强度",
        "name_en": "CO2 emissions (kg per 2021 PPP $ of GDP)",
        "data360_name_en": "Carbon intensity of GDP (kg CO2e per 2021 PPP $)",
        "source": None,
        "unit": "kg / PPP $",
        "role": "raw_for_outcome",
    },
    "renewable_share": {
        "code": "EG.FEC.RNEW.ZS",
        "data360_code": "WB_WDI_EG_FEC_RNEW_ZS",
        "name_zh": "可再生能源消费占比",
        "name_en": "Renewable energy consumption (% of total final energy)",
        "source": None,
        "unit": "%",
        "role": "outcome_alt",
    },
    "rd_gdp": {
        "code": "GB.XPD.RSDV.GD.ZS",
        "data360_code": "WB_WDI_GB_XPD_RSDV_GD_ZS",
        "name_zh": "研发创新投入占比",
        "name_en": "Research and development expenditure (% of GDP)",
        "source": None,
        "unit": "% of GDP",
        "role": "condition",
    },
    "gov_effectiveness": {
        "code": "GE.EST",
        "data360_code": "WB_WDI_GOV_WGI_GE_EST",
        "name_zh": "政府治理效能",
        "name_en": "Government Effectiveness (WGI)",
        "source": 75,
        "unit": "index (-2.5 to +2.5)",
        "role": "condition",
    },
    "reg_quality": {
        "code": "RQ.EST",
        "data360_code": "WB_WDI_GOV_WGI_RQ_EST",
        "name_zh": "监管政策质量",
        "name_en": "Regulatory Quality (WGI)",
        "source": 75,
        "unit": "index (-2.5 to +2.5)",
        "role": "condition",
    },
    "gdp_per_capita": {
        "code": "NY.GDP.PCAP.PP.CD",
        "data360_code": "WB_WDI_NY_GDP_PCAP_PP_CD",
        "name_zh": "人均GDP (PPP)",
        "name_en": "GDP per capita, PPP (current international $)",
        "source": None,
        "unit": "PPP $",
        "role": "condition",
    },
    "manufacturing_gdp": {
        "code": "NV.IND.MANF.ZS",
        "data360_code": "WB_WDI_NV_IND_MANF_ZS",
        "name_zh": "制造业增加值占比",
        "name_en": "Manufacturing, value added (% of GDP)",
        "source": None,
        "unit": "% of GDP",
        "role": "condition_alt",
    },
}

# 36 major economies across 5 regions with verified official climate/carbon policy portals
# carbon_policy_score (0-100 baseline for QCA calibration):
#   90-100: National ETS + Carbon Tax + Legally binding Net-Zero Act
#   70-89 : Regional/National ETS or Carbon Tax + Binding Climate Law
#   50-69 : National/Subnational ETS or Carbon Tax + Net-Zero Strategy
#   30-49 : Sectoral green subsidies / Renewable targets without broad carbon pricing
COUNTRIES: list[dict[str, Any]] = [
    # Europe (16)
    {
        "iso3": "SWE", "name_zh": "瑞典", "name_en": "Sweden", "region": "Europe",
        "coords": [18.06, 59.33], "carbon_policy_score": 98,
        "policy_instrument": "EU ETS + 国家碳税 + 2045 净零气候法",
        "policies": [
            {"title": "Sweden Climate Policy Framework (2045 Net-Zero)", "agency": "Government Offices of Sweden", "url": "https://www.government.se/government-policy/swedens-climate-policy-framework/"},
            {"title": "EU Emissions Trading System (EU ETS)", "agency": "European Commission", "url": "https://climate.ec.europa.eu/eu-action/eu-emissions-trading-system-eu-ets_en"},
        ],
    },
    {
        "iso3": "DNK", "name_zh": "丹麦", "name_en": "Denmark", "region": "Europe",
        "coords": [12.57, 55.68], "carbon_policy_score": 96,
        "policy_instrument": "EU ETS + 国家碳税 + 2020 气候法",
        "policies": [
            {"title": "Danish Climate Act & Green Tax Reform", "agency": "Ministry of Climate, Energy and Utilities", "url": "https://en.kefm.dk/climate/climate-act"},
            {"title": "EU Fit for 55 Package", "agency": "European Commission", "url": "https://climate.ec.europa.eu/eu-action/european-green-deal/delivering-european-green-deal_en"},
        ],
    },
    {
        "iso3": "NOR", "name_zh": "挪威", "name_en": "Norway", "region": "Europe",
        "coords": [10.75, 59.91], "carbon_policy_score": 95,
        "policy_instrument": "EU ETS 联动 + 高额国家碳税 + 气候变化法",
        "policies": [
            {"title": "Norway's Climate Action Plan", "agency": "Norwegian Ministry of Climate and Environment", "url": "https://www.regjeringen.no/en/topics/climate-and-environment/climate/id1307/"},
        ],
    },
    {
        "iso3": "FIN", "name_zh": "芬兰", "name_en": "Finland", "region": "Europe",
        "coords": [24.94, 60.17], "carbon_policy_score": 94,
        "policy_instrument": "EU ETS + 国家碳税 + 2035 碳中和气候法",
        "policies": [
            {"title": "Finland Climate Act (Carbon Neutral 2035)", "agency": "Ministry of the Environment of Finland", "url": "https://ym.fi/en/climate-act"},
        ],
    },
    {
        "iso3": "CHE", "name_zh": "瑞士", "name_en": "Switzerland", "region": "Europe",
        "coords": [7.45, 46.95], "carbon_policy_score": 95,
        "policy_instrument": "瑞士 ETS（与 EU 联动）+ CO2 税 + 气候与创新法",
        "policies": [
            {"title": "Swiss CO2 Act & Emissions Trading Scheme", "agency": "Federal Office for the Environment (FOEN)", "url": "https://www.bafu.admin.ch/bafu/en/home/topics/climate.html"},
        ],
    },
    {
        "iso3": "DEU", "name_zh": "德国", "name_en": "Germany", "region": "Europe",
        "coords": [13.40, 52.52], "carbon_policy_score": 92,
        "policy_instrument": "EU ETS + 国家燃料 ETS (nEHS) + EEG 可再生能源法",
        "policies": [
            {"title": "Federal Climate Change Act & Energiewende", "agency": "BMWK Germany", "url": "https://www.bmwk.de/Navigation/EN/Topic/topic.html?cl2Categories_LeadTopic=energy"},
        ],
    },
    {
        "iso3": "FRA", "name_zh": "法国", "name_en": "France", "region": "Europe",
        "coords": [2.35, 48.86], "carbon_policy_score": 90,
        "policy_instrument": "EU ETS + 国家碳税 + 气候与韧性法案",
        "policies": [
            {"title": "National Low-Carbon Strategy (SNBC)", "agency": "Ministry of Ecological Transition", "url": "https://www.ecologie.gouv.fr/en"},
        ],
    },
    {
        "iso3": "GBR", "name_zh": "英国", "name_en": "United Kingdom", "region": "Europe",
        "coords": [-0.13, 51.51], "carbon_policy_score": 92,
        "policy_instrument": "UK ETS + 碳价下限 (CPS) + 2050 净零气候法",
        "policies": [
            {"title": "UK Emissions Trading Scheme & Net Zero Strategy", "agency": "GOV.UK DESNZ", "url": "https://www.gov.uk/government/organisations/department-for-energy-security-and-net-zero"},
        ],
    },
    {
        "iso3": "NLD", "name_zh": "荷兰", "name_en": "Netherlands", "region": "Europe",
        "coords": [4.90, 52.37], "carbon_policy_score": 90,
        "policy_instrument": "EU ETS + 工业碳税 + 国家气候法案",
        "policies": [
            {"title": "Netherlands Climate Policy & Climate Act", "agency": "Government of the Netherlands", "url": "https://www.government.nl/topics/climate-change/climate-policy"},
        ],
    },
    {
        "iso3": "IRL", "name_zh": "爱尔兰", "name_en": "Ireland", "region": "Europe",
        "coords": [-6.26, 53.35], "carbon_policy_score": 88,
        "policy_instrument": "EU ETS + 阶梯国家碳税 + 气候行动法",
        "policies": [
            {"title": "Ireland Climate Action Plan", "agency": "Government of Ireland", "url": "https://www.gov.ie/en/campaigns/2f87c-climate-action-plan/"},
        ],
    },
    {
        "iso3": "ESP", "name_zh": "西班牙", "name_en": "Spain", "region": "Europe",
        "coords": [-3.70, 40.42], "carbon_policy_score": 84,
        "policy_instrument": "EU ETS + 气候变化与能源转型法 (LCCTE)",
        "policies": [
            {"title": "Spain Climate Change and Energy Transition Act", "agency": "MITECO Spain", "url": "https://www.miteco.gob.es/en/cambio-climatico/temas/mitigacion-politicas-y-medidas.html"},
        ],
    },
    {
        "iso3": "ITA", "name_zh": "意大利", "name_en": "Italy", "region": "Europe",
        "coords": [12.50, 41.90], "carbon_policy_score": 80,
        "policy_instrument": "EU ETS + 国家综合能源与气候计划 (PNIEC)",
        "policies": [
            {"title": "Italy Integrated National Energy and Climate Plan", "agency": "MASE Italy", "url": "https://www.mase.gov.it/"},
        ],
    },
    {
        "iso3": "POL", "name_zh": "波兰", "name_en": "Poland", "region": "Europe",
        "coords": [21.01, 52.23], "carbon_policy_score": 74,
        "policy_instrument": "EU ETS + 象征性国家碳税 + 2040 能源政策",
        "policies": [
            {"title": "Energy Policy of Poland until 2040 (PEP2040)", "agency": "Ministry of Climate and Environment", "url": "https://www.gov.pl/web/climate"},
        ],
    },
    {
        "iso3": "AUT", "name_zh": "奥地利", "name_en": "Austria", "region": "Europe",
        "coords": [16.37, 48.21], "carbon_policy_score": 88,
        "policy_instrument": "EU ETS + 国家碳定价机制 + 2040 气候中和目标",
        "policies": [
            {"title": "Austria National Carbon Pricing & Climate Strategy", "agency": "BMK Austria", "url": "https://www.bmk.gv.at/en/topics/climate-environment.html"},
        ],
    },
    {
        "iso3": "BEL", "name_zh": "比利时", "name_en": "Belgium", "region": "Europe",
        "coords": [4.35, 50.85], "carbon_policy_score": 82,
        "policy_instrument": "EU ETS + 联邦与大区国家能源气候计划",
        "policies": [
            {"title": "Belgium National Energy and Climate Plan", "agency": "FPS Public Health & Environment", "url": "https://climat.be/"},
        ],
    },
    {
        "iso3": "PRT", "name_zh": "葡萄牙", "name_en": "Portugal", "region": "Europe",
        "coords": [-9.14, 38.72], "carbon_policy_score": 87,
        "policy_instrument": "EU ETS + 国家碳税 + 2050 碳中和路线图",
        "policies": [
            {"title": "Portugal Roadmap for Carbon Neutrality 2050", "agency": "Portuguese Environment Agency", "url": "https://apambiente.pt/en"},
        ],
    },
    # Asia-Pacific (9)
    {
        "iso3": "CHN", "name_zh": "中国", "name_en": "China", "region": "Asia-Pacific",
        "coords": [116.40, 39.90], "carbon_policy_score": 78,
        "policy_instrument": "全国碳排放权交易市场 (ETS) +「双碳」1+N 政策体系",
        "policies": [
            {"title": "中国碳达峰碳中和「1+N」政策体系与全国碳市场", "agency": "生态环境部", "url": "https://www.mee.gov.cn/ywgz/ydqhbh/"},
            {"title": "World Bank Carbon Pricing Dashboard — China", "agency": "World Bank", "url": "https://carbonpricingdashboard.worldbank.org/"},
        ],
    },
    {
        "iso3": "JPN", "name_zh": "日本", "name_en": "Japan", "region": "Asia-Pacific",
        "coords": [139.69, 35.69], "carbon_policy_score": 80,
        "policy_instrument": "全球变暖对策税 + GX 绿色转型战略与碳信用体系",
        "policies": [
            {"title": "Japan Green Transformation (GX) Basic Policy", "agency": "METI Japan", "url": "https://www.meti.go.jp/english/policy/energy_environment/global_warming/index.html"},
        ],
    },
    {
        "iso3": "KOR", "name_zh": "韩国", "name_en": "South Korea", "region": "Asia-Pacific",
        "coords": [126.98, 37.57], "carbon_policy_score": 84,
        "policy_instrument": "韩国全国碳市场 (K-ETS) + 碳中和绿色增长基本法",
        "policies": [
            {"title": "Framework Act on Carbon Neutrality and Green Growth", "agency": "Ministry of Environment, Korea", "url": "https://eng.me.go.kr/"},
        ],
    },
    {
        "iso3": "SGP", "name_zh": "新加坡", "name_en": "Singapore", "region": "Asia-Pacific",
        "coords": [103.82, 1.35], "carbon_policy_score": 86,
        "policy_instrument": "国家阶梯碳税 + 2030 绿色发展蓝图",
        "policies": [
            {"title": "Singapore Carbon Tax & Green Plan 2030", "agency": "National Climate Change Secretariat (NCCS)", "url": "https://www.nccs.gov.sg/singapores-climate-action/mitigation-efforts/carbontax/"},
        ],
    },
    {
        "iso3": "AUS", "name_zh": "澳大利亚", "name_en": "Australia", "region": "Asia-Pacific",
        "coords": [149.13, -35.28], "carbon_policy_score": 76,
        "policy_instrument": "保障机制 (Safeguard Mechanism) + 2022 气候变化法",
        "policies": [
            {"title": "Australia Climate Change Act & Safeguard Mechanism", "agency": "DCCEEW Australia", "url": "https://www.dcceew.gov.au/climate-change/emissions-reduction"},
        ],
    },
    {
        "iso3": "NZL", "name_zh": "新西兰", "name_en": "New Zealand", "region": "Asia-Pacific",
        "coords": [174.78, -41.29], "carbon_policy_score": 88,
        "policy_instrument": "新西兰全国碳市场 (NZ ETS) + 零碳修正案",
        "policies": [
            {"title": "New Zealand Emissions Trading Scheme (NZ ETS)", "agency": "Ministry for the Environment", "url": "https://environment.govt.nz/what-government-is-doing/areas-of-work/climate-change/ets/"},
        ],
    },
    {
        "iso3": "IND", "name_zh": "印度", "name_en": "India", "region": "Asia-Pacific",
        "coords": [77.21, 28.61], "carbon_policy_score": 56,
        "policy_instrument": "能源节约修正案碳信用机制 (CCTS) + 国家绿氢任务",
        "policies": [
            {"title": "India National Climate Policy & Carbon Credit Trading Scheme", "agency": "Ministry of Environment, Forest and Climate Change", "url": "https://moef.gov.in/"},
        ],
    },
    {
        "iso3": "IDN", "name_zh": "印度尼西亚", "name_en": "Indonesia", "region": "Asia-Pacific",
        "coords": [106.85, -6.21], "carbon_policy_score": 58,
        "policy_instrument": "电力行业碳交易试点 + 2060 净零路线图",
        "policies": [
            {"title": "Indonesia Enhanced NDC & Carbon Economic Value", "agency": "Ministry of Energy and Mineral Resources", "url": "https://www.esdm.go.id/en"},
        ],
    },
    {
        "iso3": "VNM", "name_zh": "越南", "name_en": "Vietnam", "region": "Asia-Pacific",
        "coords": [105.85, 21.03], "carbon_policy_score": 50,
        "policy_instrument": "环境保护法碳市场规划 + 第八版国家电力规划 (PDP8)",
        "policies": [
            {"title": "Vietnam National Strategy on Climate Change to 2050", "agency": "UNFCCC / MONRE", "url": "https://unfccc.int/NDCREG"},
        ],
    },
    # Americas (7)
    {
        "iso3": "USA", "name_zh": "美国", "name_en": "United States", "region": "Americas",
        "coords": [-77.04, 38.91], "carbon_policy_score": 72,
        "policy_instrument": "通胀削减法案 (IRA) 绿色税收抵免 + 加州/RGGI 区域碳市场",
        "policies": [
            {"title": "Inflation Reduction Act Clean Energy Provisions", "agency": "U.S. Department of Energy", "url": "https://www.energy.gov/lpo/inflation-reduction-act-2022"},
            {"title": "EPA Climate Change Regulatory Actions", "agency": "U.S. EPA", "url": "https://www.epa.gov/climate-change"},
        ],
    },
    {
        "iso3": "CAN", "name_zh": "加拿大", "name_en": "Canada", "region": "Americas",
        "coords": [-75.70, 45.42], "carbon_policy_score": 89,
        "policy_instrument": "联邦碳定价基准 (OBPS + 燃料税) + 净零问责法",
        "policies": [
            {"title": "Canada Carbon Pollution Pricing Systems", "agency": "Environment and Climate Change Canada", "url": "https://www.canada.ca/en/environment-climate-change/services/climate-change/pricing-pollution-how-it-will-work.html"},
        ],
    },
    {
        "iso3": "BRA", "name_zh": "巴西", "name_en": "Brazil", "region": "Americas",
        "coords": [-47.88, -15.79], "carbon_policy_score": 68,
        "policy_instrument": "国家气候变化政策 + 巴西碳市场法案 (SBCE) + 生物燃料/水电政策",
        "policies": [
            {"title": "Brazil Ecological Transformation Plan & NDC", "agency": "UNFCCC / Ministry of Environment", "url": "https://unfccc.int/NDCREG"},
        ],
    },
    {
        "iso3": "MEX", "name_zh": "墨西哥", "name_en": "Mexico", "region": "Americas",
        "coords": [-99.13, 19.43], "carbon_policy_score": 64,
        "policy_instrument": "联邦碳税 + 墨西哥碳交易试点 (Mexico ETS)",
        "policies": [
            {"title": "Mexico General Law on Climate Change & Carbon Tax", "agency": "World Bank Carbon Pricing Dashboard", "url": "https://carbonpricingdashboard.worldbank.org/"},
        ],
    },
    {
        "iso3": "CHL", "name_zh": "智利", "name_en": "Chile", "region": "Americas",
        "coords": [-70.65, -33.45], "carbon_policy_score": 80,
        "policy_instrument": "国家碳税 + 气候变化框架法 + 绿氢与退煤战略",
        "policies": [
            {"title": "Chile Framework Law on Climate Change", "agency": "Ministry of the Environment of Chile", "url": "https://mma.gob.cl/cambio-climatico/"},
        ],
    },
    {
        "iso3": "URY", "name_zh": "乌拉圭", "name_en": "Uruguay", "region": "Americas",
        "coords": [-56.16, -34.90], "carbon_policy_score": 82,
        "policy_instrument": "CO2 燃料碳税 + 国家能源政策（>90% 可再生电力）",
        "policies": [
            {"title": "Uruguay Carbon Tax & Long-Term Climate Strategy", "agency": "World Bank Carbon Pricing Dashboard", "url": "https://carbonpricingdashboard.worldbank.org/"},
        ],
    },
    {
        "iso3": "COL", "name_zh": "哥伦比亚", "name_en": "Colombia", "region": "Americas",
        "coords": [-74.07, 4.71], "carbon_policy_score": 72,
        "policy_instrument": "国家碳税 + 气候行动法 (Law 2169)",
        "policies": [
            {"title": "Colombia Climate Action Law & Carbon Tax", "agency": "World Bank Carbon Pricing Dashboard", "url": "https://carbonpricingdashboard.worldbank.org/"},
        ],
    },
    # Middle East & Africa (4)
    {
        "iso3": "ZAF", "name_zh": "南非", "name_en": "South Africa", "region": "Africa & Middle East",
        "coords": [28.19, -25.75], "carbon_policy_score": 66,
        "policy_instrument": "南非国家碳税法案 + 公正能源转型伙伴关系 (JETP)",
        "policies": [
            {"title": "South Africa Carbon Tax Act & Climate Change Act", "agency": "DFFE South Africa", "url": "https://www.dffe.gov.za/"},
        ],
    },
    {
        "iso3": "MAR", "name_zh": "摩洛哥", "name_en": "Morocco", "region": "Africa & Middle East",
        "coords": [-6.84, 34.02], "carbon_policy_score": 58,
        "policy_instrument": "国家可再生能源战略（2030 年 52% 装机目标）",
        "policies": [
            {"title": "Morocco National Energy Strategy & NDC", "agency": "UNFCCC NDC Registry", "url": "https://unfccc.int/NDCREG"},
        ],
    },
    {
        "iso3": "ARE", "name_zh": "阿联酋", "name_en": "United Arab Emirates", "region": "Africa & Middle East",
        "coords": [54.37, 24.45], "carbon_policy_score": 60,
        "policy_instrument": "2050 净零战略 + 清洁能源与核电扩张计划",
        "policies": [
            {"title": "UAE Net Zero 2050 Strategic Initiative", "agency": "UAE Government Portal", "url": "https://u.ae/en/information-and-services/environment-and-energy/climate-change"},
        ],
    },
    {
        "iso3": "TUR", "name_zh": "土耳其", "name_en": "Turkiye", "region": "Africa & Middle East",
        "coords": [32.86, 39.93], "carbon_policy_score": 54,
        "policy_instrument": "2053 净零目标 + 国家 ETS 立法推进",
        "policies": [
            {"title": "Turkiye 2053 Net Zero Target & Climate Strategy", "agency": "UNFCCC NDC Registry", "url": "https://unfccc.int/NDCREG"},
        ],
    },
]


def fetch_indicator_mrv(
    iso3_list: list[str],
    indicator_code: str,
    source: int | None = None,
) -> dict[str, dict[str, Any]]:
    """Fetch World Bank indicator for all countries and keep Most Recent Value (MRV)."""
    joined = ";".join(iso3_list)
    url = f"{WB_API_BASE}/country/{joined}/indicator/{indicator_code}"
    params: dict[str, Any] = {
        "date": DATE_RANGE,
        "format": "json",
        "per_page": 2000,
    }
    if source is not None:
        params["source"] = source

    headers = {"User-Agent": USER_AGENT}
    for attempt in range(3):
        resp = requests.get(url, params=params, headers=headers, timeout=30)
        if resp.status_code == 200:
            break
        time.sleep(1.5 * (attempt + 1))
    resp.raise_for_status()

    payload = resp.json()
    if not isinstance(payload, list) or len(payload) < 2 or payload[1] is None:
        return {}

    best: dict[str, dict[str, Any]] = {}
    for row in payload[1]:
        iso3 = row.get("countryiso3code")
        val = row.get("value")
        year_str = row.get("date")
        if not iso3 or val is None or not year_str:
            continue
        year = int(year_str)
        if iso3 not in best or year > best[iso3]["year"]:
            best[iso3] = {"value": round(float(val), 4), "year": year}
    return best


def fetch_indicator_data360(
    iso3_list: list[str],
    indicator_id: str,
) -> dict[str, dict[str, Any]]:
    """Fallback: fetch official World Bank Data360 series and keep Most Recent Value (MRV)."""
    wanted = set(iso3_list)
    rows: list[dict[str, Any]] = []
    skip = 0
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    while True:
        params: dict[str, Any] = {
            "DATABASE_ID": "WB_WDI",
            "INDICATOR": indicator_id,
            "timePeriodFrom": DATE_RANGE.split(":")[0],
            "timePeriodTo": DATE_RANGE.split(":")[1],
            "top": 1000,
            "skip": skip,
        }
        resp = requests.get(DATA360_API_BASE, params=params, headers=headers, timeout=60)
        resp.raise_for_status()
        payload = resp.json()
        batch = payload.get("value", []) or []
        rows.extend(batch)
        skip += len(batch)
        if not batch or skip >= int(payload.get("count", 0)):
            break

    best: dict[str, dict[str, Any]] = {}
    for row in rows:
        iso3 = row.get("REF_AREA")
        val = row.get("OBS_VALUE")
        year_str = row.get("TIME_PERIOD")
        if iso3 not in wanted or val is None or not year_str:
            continue
        year = int(year_str)
        if iso3 not in best or year > best[iso3]["year"]:
            best[iso3] = {"value": round(float(val), 4), "year": year}
    return best


def build_snapshot() -> dict[str, Any]:
    iso3_list = [c["iso3"] for c in COUNTRIES]
    fetched: dict[str, dict[str, dict[str, Any]]] = {}
    data_access: dict[str, dict[str, Any]] = {}
    legacy_api_available = True

    for key, meta in INDICATORS.items():
        print(f"Fetching {key} ({meta['code']})...")
        indicator_data: dict[str, dict[str, Any]] = {}
        if legacy_api_available:
            try:
                indicator_data = fetch_indicator_mrv(
                    iso3_list=iso3_list,
                    indicator_code=meta["code"],
                    source=meta["source"],
                )
            except requests.RequestException as exc:
                legacy_api_available = False
                print(f"  Legacy v2 API unavailable ({type(exc).__name__}); switching to Data360 API fallback.")
            if indicator_data:
                data_access[key] = {
                    "endpoint": "World Bank v2 API",
                    "code": meta["code"],
                    "source": meta["source"],
                }
            elif legacy_api_available:
                print("  Legacy v2 API returned no data; trying Data360 API fallback.")

        if not indicator_data:
            d360_code = meta["data360_code"]
            indicator_data = fetch_indicator_data360(
                iso3_list=iso3_list,
                indicator_id=d360_code,
            )
            data_access[key] = {
                "endpoint": "World Bank Data360 API",
                "code": d360_code,
                "legacy_code": meta["code"],
            }
            if key == "co2_per_gdp":
                data_access[key]["note"] = (
                    "Data360 WDI series WB_WDI_EN_GHG_CO2_RT_GDP_PP_KD "
                    "(Carbon intensity of GDP, kg CO2e per 2021 PPP $) — "
                    "the current official WDI series replacing legacy code EN.ATM.CO2E.PP.GD.KD."
                )
            print(f"  Fetched via Data360: {d360_code}")

        fetched[key] = indicator_data
        time.sleep(0.4)

    records: list[dict[str, Any]] = []
    missing_counts: dict[str, int] = {k: 0 for k in INDICATORS}
    missing_counts["carbon_productivity"] = 0

    for c in COUNTRIES:
        iso3 = c["iso3"]
        metrics: dict[str, Any] = {}
        metric_years: dict[str, int | None] = {}

        for key in INDICATORS:
            item = fetched[key].get(iso3)
            if item is None:
                metrics[key] = None
                metric_years[key] = None
                missing_counts[key] += 1
            else:
                metrics[key] = item["value"]
                metric_years[key] = item["year"]

        # Derived primary outcome: carbon_productivity = 1 / co2_per_gdp (PPP $ per kg CO2)
        co2_val = metrics.get("co2_per_gdp")
        if co2_val is not None and co2_val > 0:
            metrics["carbon_productivity"] = round(1.0 / co2_val, 4)
            metric_years["carbon_productivity"] = metric_years["co2_per_gdp"]
        else:
            metrics["carbon_productivity"] = None
            metric_years["carbon_productivity"] = None
            missing_counts["carbon_productivity"] += 1

        metrics["carbon_policy_score"] = c["carbon_policy_score"]
        metric_years["carbon_policy_score"] = 2025

        records.append(
            {
                "iso3": iso3,
                "name_zh": c["name_zh"],
                "name_en": c["name_en"],
                "region": c["region"],
                "coords": c["coords"],
                "policy_instrument": c["policy_instrument"],
                "policies": c["policies"],
                "metrics": metrics,
                "metric_years": metric_years,
            }
        )

    snapshot = {
        "schema_version": "1.0.0",
        "dataset_id": "global_green_transition_2026",
        "title_zh": "全球 36 国绿色低碳转型政策组态数据集",
        "title_en": "Global 36-Country Green Transition Policy QCA Dataset",
        "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "date_window": DATE_RANGE,
        "cleaning_method": "MRV (Most Recent non-null Value within 2018-2025; no synthetic imputation)",
        "sources": [
            "World Bank Open Data API — World Development Indicators (WDI)",
            "World Bank Open Data API — Worldwide Governance Indicators (WGI, source=75)",
            "World Bank Data360 API (WB_WDI, automatic fallback when v2 API is unavailable)",
            "World Bank Carbon Pricing Dashboard & Official National Climate Portals (link-only)",
        ],
        "data_access": data_access,
        "variables": [
            {"id": "carbon_productivity", "name_zh": "国家碳生产率 (Y)", "role": "outcome", "unit": "PPP $ / kg CO2e", "wb_code": "1 / EN.GHG.CO2.RT.GDP.PP.KD (legacy: 1 / EN.ATM.CO2E.PP.GD.KD)"},
            {"id": "renewable_share", "name_zh": "可再生能源占比 (备选Y)", "role": "outcome_alt", "unit": "%", "wb_code": "EG.FEC.RNEW.ZS"},
            {"id": "rd_gdp", "name_zh": "研发创新投入 (X1)", "role": "condition", "unit": "% of GDP", "wb_code": "GB.XPD.RSDV.GD.ZS"},
            {"id": "gov_effectiveness", "name_zh": "政府治理效能 (X2)", "role": "condition", "unit": "WGI (-2.5~+2.5)", "wb_code": "GE.EST (source=75)"},
            {"id": "reg_quality", "name_zh": "监管政策质量 (X3)", "role": "condition", "unit": "WGI (-2.5~+2.5)", "wb_code": "RQ.EST (source=75)"},
            {"id": "gdp_per_capita", "name_zh": "经济发展水平 (X4)", "role": "condition", "unit": "PPP $", "wb_code": "NY.GDP.PCAP.PP.CD"},
            {"id": "carbon_policy_score", "name_zh": "碳定价与气候政策强度 (X5)", "role": "condition", "unit": "0-100 index", "wb_code": "Curated Policy Index"},
            {"id": "manufacturing_gdp", "name_zh": "制造业占比 (备选X)", "role": "condition_alt", "unit": "% of GDP", "wb_code": "NV.IND.MANF.ZS"},
        ],
        "countries": records,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2), encoding="utf-8")

    print("\n=== PoliQCA Snapshot Built ===")
    print(f"Output : {OUTPUT_PATH}")
    print(f"Countries: {len(records)}")
    for k, miss in missing_counts.items():
        cov = (len(records) - miss) / len(records) * 100
        print(f"  - {k:22s}: missing={miss:2d} / {len(records)} (coverage {cov:.1f}%)")
    return snapshot


if __name__ == "__main__":
    build_snapshot()