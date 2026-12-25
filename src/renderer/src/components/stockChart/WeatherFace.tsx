import React, { useMemo } from 'react';
import {
  Cloud, CloudDrizzle, CloudFog, CloudHail, CloudLightning, CloudMoon, CloudRain, CloudRainWind, CloudSnow, CloudSun, Droplet, Moon, Sun, type LucideIcon,
} from 'lucide-react';
import { weatherDays, weatherTiles, type TurnWeatherChart, type WeatherTile } from '../../../../shared/weatherChart';
import { chanceText, dayWithWeekday, degrees, monthDay, placeOf, rainAmount, skyOfDay, weatherNotes, weatherSpan, weatherTotals, type WeatherChartLabels } from '../../../../shared/weatherChartLabels';
import type { Sky } from '../../../../shared/weatherCodes';
import './stockChart.css';

const ICONS: Readonly<Record<Sky, LucideIcon>> = {
  clear: Sun, mostlyClear: CloudSun, partlyCloudy: CloudSun, overcast: Cloud, fog: CloudFog, drizzle: CloudDrizzle,
  rain: CloudRain, heavyRain: CloudRainWind, showers: CloudRain, freezing: CloudHail, sleet: CloudHail, snow: CloudSnow, thunder: CloudLightning,
};
const AT_NIGHT: Partial<Record<Sky, LucideIcon>> = { clear: Moon, mostlyClear: CloudMoon, partlyCloudy: CloudMoon };

function SkyIcon({ sky, night = false, big = false }: { sky: Sky; night?: boolean; big?: boolean }): React.ReactElement {
  const Icon = (night ? AT_NIGHT[sky] : undefined) ?? ICONS[sky];
  return <Icon className={big ? 'weather-sky weather-sky-big' : 'weather-sky'} data-sky={sky} strokeWidth={1.75} aria-hidden />;
}

const rangeText = (low: number | null, high: number | null): string => (degrees(low) === degrees(high) ? degrees(high) : `${degrees(low)} – ${degrees(high)}`);

function Tile({ tile, chart, labels }: { tile: WeatherTile; chart: TurnWeatherChart; labels: WeatherChartLabels }): React.ReactElement {
  const rain = tile.chance === null ? tile.rain : null;
  return (
    <li className="weather-tile">
      <span className="weather-tile-name">{tile.part ? labels.parts[tile.part] : `${labels.weekdays[new Date(tile.date).getUTCDay()]} ${monthDay(tile.date)}`}</span>
      {tile.sky && <SkyIcon sky={tile.sky} night={tile.part === 'evening'} />}
      {tile.sky && <span className="weather-tile-sky">{labels.sky[tile.sky]}</span>}
      <span className="weather-tile-warm">{rangeText(tile.low, tile.high)}</span>
      {(tile.chance !== null || rain !== null) && (
        <span className="weather-tile-rain" aria-label={`${tile.chance === null ? '' : `${labels.chance} `}${tile.chance === null ? rainAmount(rain, chart, labels) : chanceText(tile.chance)}`}>
          <Droplet aria-hidden />
          {tile.chance === null ? `${rain} ${chart.p}` : chanceText(tile.chance)}
        </span>
      )}
    </li>
  );
}

export function WeatherFace({ chart, labels, tone }: { chart: TurnWeatherChart; labels: WeatherChartLabels; tone?: 'light' | 'dark' }): React.ReactElement {
  const tiles = useMemo(() => weatherTiles(chart), [chart]);
  const { low, high } = weatherTotals(chart);
  const sky = skyOfDay(chart);
  const oneDay = weatherDays(chart).length === 1;
  return (
    <div className="weather-face" data-tone={tone}>
      <div className="weather-head">
        {sky && <SkyIcon sky={sky} big />}
        <div>
          <div className="weather-title">
            <span>{sky ? labels.sky[sky] : placeOf(chart)}</span>
            <span>{rangeText(low, high)}</span>
          </div>
          <div className="weather-about">
            {sky && <span>{placeOf(chart)}</span>}
            <span>{oneDay ? dayWithWeekday(chart, labels) : weatherSpan(chart)}</span>
            {}
            {oneDay && weatherNotes(chart, labels).map((note) => <span key={note} className="weather-note">{note}</span>)}
          </div>
        </div>
      </div>
      {tiles.length > 1 && <ul className="weather-tiles">{tiles.map((tile) => <Tile key={`${tile.date}${tile.part ?? ''}`} tile={tile} chart={chart} labels={labels} />)}</ul>}
    </div>
  );
}
