// Vehicle model builder. Car bodies are lofted from side-profile splines and superellipse cross-sections:
// real wheel arches, a shoulder line, a tumblehome glasshouse with A/B/C pillars, rounded plan corners.
// The paint shader decides glass vs paint vs trim per pixel, so one body mesh carries everything.
import * as THREE from 'three';
import { G, clamp, smooth, rng } from '../core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ------------------------------------------------------------------ body templates
// top: lower-body upper profile [xFrac, yFrac*H]; roof: glasshouse [xFrac(, yFrac)] first/last sit on the belt.
const TPL = {
  super:   { top: [[0, .52], [.03, .7], [.14, .78], [.33, .72], [.46, .64], [.6, .6], [.76, .5], [.93, .36], [1, .27]], roof: [[.3], [.47, 1], [.59, .98], [.77]], tg: .7, n: 3.2, rcF: .5, rcR: .35, flare: .07, rearSideGlass: 1 },
  gt:      { top: [[0, .55], [.03, .76], [.1, .8], [.25, .78], [.5, .72], [.75, .64], [.95, .48], [1, .38]], roof: [[.12], [.32, 1], [.5, .98], [.66]], tg: .74, n: 3.4, rcF: .45, rcR: .35, flare: .05 },
  coupe:   { top: [[0, .42], [.05, .6], [.2, .64], [.5, .62], [.75, .58], [.94, .46], [1, .36]], roof: [[.05], [.36, 1], [.53, .98], [.69]], tg: .76, n: 3.0, rcF: .55, rcR: .55, flare: .06 },
  jdm:     { top: [[0, .55], [.03, .73], [.12, .76], [.3, .73], [.62, .68], [.85, .6], [.97, .5], [1, .42]], roof: [[.13], [.36, 1], [.55, .99], [.7]], tg: .78, n: 3.6, rcF: .4, rcR: .3, flare: .03 },
  muscle:  { top: [[0, .55], [.02, .72], [.08, .76], [.26, .74], [.4, .72], [.62, .71], [.9, .68], [.98, .6], [1, .5]], roof: [[.17], [.36, 1], [.53, 1], [.66]], tg: .82, n: 4.2, rcF: .25, rcR: .2, flare: .04 },
  classic: { top: [[0, .56], [.02, .72], [.1, .75], [.3, .74], [.36, .72], [.65, .71], [.92, .69], [.99, .62], [1, .52]], roof: [[.3], [.38, 1], [.56, 1], [.66]], tg: .86, n: 5, rcF: .2, rcR: .2, flare: 0 },
  sedan:   { top: [[0, .48], [.02, .62], [.07, .68], [.24, .69], [.6, .66], [.82, .6], [.96, .52], [1, .42]], roof: [[.24], [.37, 1], [.57, 1], [.69]], tg: .82, n: 3.8, rcF: .4, rcR: .35, flare: .02 },
  hatch:   { top: [[0, .5], [.03, .64], [.1, .66], [.6, .64], [.8, .58], [.95, .5], [1, .42]], roof: [[.035], [.13, .97], [.58, 1], [.67]], tg: .82, n: 3.6, rcF: .45, rcR: .35, flare: .02 },
  wagon:   { top: [[0, .48], [.02, .62], [.07, .66], [.3, .67], [.6, .65], [.82, .6], [.96, .52], [1, .42]], roof: [[.03], [.07, .98], [.58, 1], [.69]], tg: .84, n: 3.8, rcF: .4, rcR: .3, flare: .01 },
  suv:     { top: [[0, .5], [.02, .58], [.05, .6], [.6, .58], [.78, .56], [.95, .5], [1, .42]], roof: [[.03], [.065, .99], [.6, 1], [.72]], tg: .86, n: 4.4, rcF: .45, rcR: .3, flare: .03, clad: 1 },
  offroad: { top: [[0, .5], [.01, .56], [.6, .56], [.75, .56], [.98, .54], [1, .45]], roof: [[.015], [.03, 1], [.64, 1], [.72]], tg: .93, n: 7, rcF: .15, rcR: .12, flare: .05, clad: 1 },
  pickup:  { top: [[0, .5], [.01, .6], [.4, .6], [.8, .6], [.97, .56], [1, .47]], roof: [[.405], [.42, 1], [.64, 1], [.74]], tg: .9, n: 5.5, rcF: .25, rcR: .1, flare: .04, bed: [.02, .39], clad: 1 },
  van:     { top: [[0, .42], [.01, .46], [.8, .46], [.9, .44], [1, .36]], roof: [[.005], [.012, 1], [.8, 1], [.93]], tg: .95, n: 7, rcF: .3, rcR: .12, flare: 0, rearSideGlass: 0, vanBody: 1 },
  minivan: { top: [[0, .45], [.02, .5], [.7, .5], [.88, .46], [1, .38]], roof: [[.02], [.05, .98], [.66, 1], [.86]], tg: .88, n: 4.5, rcF: .5, rcR: .3, flare: 0 },
};

// ------------------------------------------------------------------ catalogue (30+ vehicles, fictional brands)
// power kW, mass kg, top km/h, drive, grip mult
export const CATALOG = [
  // --- hypercars / supercars
  { id: 'vortex', name: 'Ocelot Vortex Hyper', cls: 'Hypercar', tpl: 'super', L: 4.62, W: 2.06, H: 1.12, R: .36, WB: 2.7, FO: .98, price: 2400000, kw: 900, kg: 1450, top: 380, drive: 'AWD', grip: 1.35, light: 'slim', tail: 'bar', wheel: 'multi', wing: 1, colors: ['#e8e8ea', '#111214', '#ff6a00', '#d1001f'], sound: { cyl: 8, idle: 950, red: 9000, tone: 1.2 } },
  { id: 'stellato', name: 'Stellato V12 Furia', cls: 'Supercar', tpl: 'super', L: 4.72, W: 2.03, H: 1.15, R: .355, WB: 2.7, FO: 1.05, price: 1800000, kw: 610, kg: 1550, top: 350, drive: 'AWD', grip: 1.3, light: 'slim', tail: 'quad', wheel: 'five', colors: ['#c9a227', '#6b8f23', '#ff4f00', '#1b1b1d'], sound: { cyl: 12, idle: 1000, red: 8800, tone: 1.35 } },
  { id: 'raptora', name: 'Raptora SVJ', cls: 'Supercar', tpl: 'super', L: 4.5, W: 2.0, H: 1.13, R: .35, WB: 2.65, FO: 1.0, price: 1250000, kw: 560, kg: 1520, top: 335, drive: 'AWD', grip: 1.28, light: 'slim', tail: 'bar', wheel: 'multi', wing: 1, colors: ['#9ad000', '#e0a800', '#2a2a2e', '#ffffff'], sound: { cyl: 10, idle: 1000, red: 8500, tone: 1.25 } },
  { id: 'ignis', name: 'Ignis Grand Tourer', cls: 'Supercar', tpl: 'gt', L: 4.68, W: 1.98, H: 1.25, R: .35, WB: 2.8, FO: .9, price: 640000, kw: 520, kg: 1690, top: 325, drive: 'RWD', grip: 1.15, light: 'swept', tail: 'pair', wheel: 'five', colors: ['#7a0f14', '#0e2b5a', '#c2c5c9', '#151515'], sound: { cyl: 12, idle: 900, red: 7800, tone: 1.0 } },
  { id: 'kestrel', name: 'Kestrel RS-R', cls: 'Supercar', tpl: 'super', L: 4.45, W: 1.95, H: 1.18, R: .34, WB: 2.6, FO: .95, price: 520000, kw: 470, kg: 1480, top: 318, drive: 'RWD', grip: 1.22, light: 'swept', tail: 'pair', wheel: 'five', wing: 1, colors: ['#ff2d55', '#f2f2f2', '#0a84ff', '#ffcc00'], sound: { cyl: 8, idle: 1000, red: 8700, tone: 1.15 } },
  { id: 'specter', name: 'Specter E-Hyper', cls: 'Hypercar', tpl: 'super', L: 4.75, W: 2.02, H: 1.1, R: .36, WB: 2.75, FO: 1.05, price: 2100000, kw: 1400, kg: 1950, top: 410, drive: 'AWD', grip: 1.32, light: 'slim', tail: 'bar', wheel: 'aero', colors: ['#2fd5ff', '#e9e9e9', '#0c0c0e', '#7b2cff'], sound: { electric: 1 } },
  // --- sports
  { id: 'corsa', name: 'Pfister Corsa 9R', cls: 'Sports', tpl: 'coupe', L: 4.52, W: 1.85, H: 1.3, R: .34, WB: 2.45, FO: .95, price: 210000, kw: 390, kg: 1450, top: 305, drive: 'RWD', grip: 1.18, light: 'round', tail: 'bar', wheel: 'five', colors: ['#5b6e7a', '#f5f5f0', '#e5b700', '#2b8a3e'], sound: { cyl: 6, idle: 900, red: 9000, tone: 1.1 } },
  { id: 'zephyr', name: 'Zephyr Coupe GT', cls: 'Sports', tpl: 'gt', L: 4.42, W: 1.88, H: 1.3, R: .33, WB: 2.6, FO: .85, price: 145000, kw: 340, kg: 1520, top: 285, drive: 'RWD', grip: 1.1, light: 'swept', tail: 'pair', wheel: 'multi', colors: ['#3a3f8f', '#bfc3c7', '#a10e18', '#101010'], sound: { cyl: 8, idle: 850, red: 7500, tone: .95 } },
  { id: 'mako', name: 'Mako GTS Roadster', cls: 'Sports', tpl: 'gt', L: 4.3, W: 1.9, H: 1.22, R: .33, WB: 2.5, FO: .85, price: 118000, kw: 330, kg: 1420, top: 290, drive: 'RWD', grip: 1.14, light: 'swept', tail: 'pair', wheel: 'five', colors: ['#d64b1f', '#1e5b4f', '#eeeeee', '#222'], sound: { cyl: 8, idle: 900, red: 7600, tone: 1.0 } },
  { id: 'tempest', name: 'Karin Tempest RS', cls: 'Sports', tpl: 'jdm', L: 4.6, W: 1.88, H: 1.34, R: .33, WB: 2.65, FO: .9, price: 98000, kw: 420, kg: 1600, top: 300, drive: 'AWD', grip: 1.16, light: 'quad', tail: 'round4', wheel: 'multi', wing: 1, colors: ['#1f3f8f', '#d9d9d9', '#121212', '#b8860b'], sound: { cyl: 6, idle: 950, red: 7800, tone: 1.05 } },
  { id: 'hachi', name: 'Hachi 86 Coupe', cls: 'Sports', tpl: 'jdm', L: 4.24, W: 1.78, H: 1.29, R: .31, WB: 2.57, FO: .82, price: 42000, kw: 152, kg: 1270, top: 226, drive: 'RWD', grip: 1.02, light: 'swept', tail: 'pair', wheel: 'five', colors: ['#f0f0f0', '#d00000', '#ff8c00', '#3b3b3b'], sound: { cyl: 4, idle: 850, red: 7400, tone: .9 } },
  { id: 'bolt', name: 'Bolt GT Electric', cls: 'Sports', tpl: 'sedan', L: 4.85, W: 1.96, H: 1.42, R: .35, WB: 2.9, FO: .9, price: 112000, kw: 560, kg: 2200, top: 260, drive: 'AWD', grip: 1.12, light: 'slim', tail: 'bar', wheel: 'aero', colors: ['#c9ccd0', '#1a1a1a', '#b3001b', '#14396b'], sound: { electric: 1 } },
  // --- muscle
  { id: 'ravager', name: 'Ravager SS 6.2', cls: 'Muscle', tpl: 'muscle', L: 4.95, W: 1.92, H: 1.36, R: .35, WB: 2.85, FO: .95, price: 68000, kw: 485, kg: 1750, top: 290, drive: 'RWD', grip: 1.02, light: 'quad', tail: 'pair', wheel: 'five', stripes: 1, colors: ['#ff6b00', '#0b0b0b', '#1e40af', '#e5e7eb'], sound: { cyl: 8, idle: 700, red: 6800, tone: .75, lope: 1 } },
  { id: 'stallion', name: 'Stallion GT500', cls: 'Muscle', tpl: 'muscle', L: 4.8, W: 1.92, H: 1.38, R: .35, WB: 2.72, FO: .92, price: 74000, kw: 560, kg: 1760, top: 290, drive: 'RWD', grip: 1.04, light: 'swept', tail: 'tri', wheel: 'multi', stripes: 1, colors: ['#0f3fa8', '#c8102e', '#f2f2f2', '#2c2c2c'], sound: { cyl: 8, idle: 720, red: 7200, tone: .8, lope: 1 } },
  { id: 'dominus', name: 'Dominus 70 Classic', cls: 'Muscle', tpl: 'classic', L: 5.1, W: 1.95, H: 1.33, R: .34, WB: 2.95, FO: .98, price: 58000, kw: 320, kg: 1680, top: 235, drive: 'RWD', grip: .9, light: 'round2', tail: 'bar', wheel: 'steel', chrome: 1, colors: ['#7a1b1b', '#2f5233', '#ead9b0', '#111'], sound: { cyl: 8, idle: 650, red: 6000, tone: .7, lope: 1.4 } },
  { id: 'brawler', name: 'Brawler Hellion 4-Door', cls: 'Muscle', tpl: 'sedan', L: 5.08, W: 1.92, H: 1.46, R: .35, WB: 3.05, FO: .95, price: 82000, kw: 530, kg: 2000, top: 300, drive: 'RWD', grip: 1.0, light: 'quad', tail: 'bar', wheel: 'five', colors: ['#2b2b2b', '#5b1a8a', '#b30000', '#d4d4d4'], sound: { cyl: 8, idle: 700, red: 6500, tone: .72, lope: 1 } },
  // --- sedans / luxury
  { id: 'aurelia', name: 'Aurelia S-Class 650', cls: 'Luxury', tpl: 'sedan', L: 5.25, W: 1.95, H: 1.5, R: .36, WB: 3.2, FO: .92, price: 145000, kw: 390, kg: 2150, top: 250, drive: 'AWD', grip: 1.0, light: 'slim', tail: 'pair', wheel: 'multi', chrome: 1, colors: ['#0e0e10', '#8a8f96', '#e8e6e1', '#1c2b40'], sound: { cyl: 8, idle: 650, red: 6500, tone: .85, smooth: 1 } },
  { id: 'meridian', name: 'Meridian M5 Sport', cls: 'Sedan', tpl: 'sedan', L: 4.98, W: 1.9, H: 1.47, R: .35, WB: 2.98, FO: .9, price: 98000, kw: 460, kg: 1900, top: 305, drive: 'AWD', grip: 1.08, light: 'swept', tail: 'pair', wheel: 'five', colors: ['#00405a', '#efefef', '#4a4a4a', '#6d0f14'], sound: { cyl: 8, idle: 800, red: 7200, tone: .9 } },
  { id: 'commuter', name: 'Commuter LX', cls: 'Sedan', tpl: 'sedan', L: 4.65, W: 1.82, H: 1.45, R: .32, WB: 2.75, FO: .92, price: 26000, kw: 125, kg: 1400, top: 200, drive: 'FWD', grip: .92, light: 'swept', tail: 'pair', wheel: 'cover', colors: ['#a7adb4', '#ffffff', '#2c3e50', '#7d1c1c', '#5c6b3c', '#1a1a1a'], sound: { cyl: 4, idle: 800, red: 6400, tone: .85 } },
  { id: 'velo', name: 'Velo City Hatch', cls: 'Compact', tpl: 'hatch', L: 4.1, W: 1.79, H: 1.48, R: .31, WB: 2.62, FO: .82, price: 21000, kw: 110, kg: 1250, top: 195, drive: 'FWD', grip: .95, light: 'swept', tail: 'pair', wheel: 'five', colors: ['#d7263d', '#f4f4f4', '#1b998b', '#2e294e', '#f9c80e'], sound: { cyl: 4, idle: 850, red: 6600, tone: .95 } },
  { id: 'taxi', name: 'Downtown Cab Co. Taxi', cls: 'Service', tpl: 'sedan', L: 4.95, W: 1.85, H: 1.5, R: .33, WB: 2.9, FO: .95, price: 30000, kw: 150, kg: 1600, top: 200, drive: 'RWD', grip: .9, light: 'swept', tail: 'pair', wheel: 'cover', taxi: 1, colors: ['#ffc20e'], sound: { cyl: 6, idle: 750, red: 6000, tone: .8 } },
  { id: 'paragon', name: 'Paragon Estate Wagon', cls: 'Sedan', tpl: 'wagon', L: 4.92, W: 1.88, H: 1.5, R: .34, WB: 2.92, FO: .9, price: 52000, kw: 250, kg: 1780, top: 250, drive: 'AWD', grip: 1.0, light: 'slim', tail: 'pair', wheel: 'multi', colors: ['#3b4a3f', '#c0c0c0', '#0b2545', '#8c2f39'], sound: { cyl: 6, idle: 750, red: 6500, tone: .9 } },
  // --- SUVs, trucks, vans
  { id: 'atlas', name: 'Atlas XL Escalante', cls: 'SUV', tpl: 'suv', L: 5.3, W: 2.06, H: 1.92, R: .41, WB: 3.07, FO: .95, price: 98000, kw: 313, kg: 2700, top: 210, drive: 'AWD', grip: .95, light: 'tall', tail: 'tall', wheel: 'multi', chrome: 1, rack: 0, colors: ['#0c0c0c', '#f0f0f0', '#3a3a3c', '#5b0f14'], sound: { cyl: 8, idle: 650, red: 6000, tone: .75 } },
  { id: 'baron', name: 'Baron Lux SUV', cls: 'SUV', tpl: 'suv', L: 5.0, W: 2.0, H: 1.76, R: .4, WB: 3.0, FO: .9, price: 88000, kw: 390, kg: 2300, top: 250, drive: 'AWD', grip: 1.0, light: 'slim', tail: 'bar', wheel: 'five', colors: ['#2d3436', '#dfe6e9', '#6c5ce7', '#2d6a4f'], sound: { cyl: 8, idle: 700, red: 6500, tone: .85 } },
  { id: 'urbana', name: 'Urbana Crossover', cls: 'SUV', tpl: 'suv', L: 4.55, W: 1.86, H: 1.66, R: .36, WB: 2.7, FO: .88, price: 34000, kw: 140, kg: 1600, top: 200, drive: 'FWD', grip: .92, light: 'swept', tail: 'pair', wheel: 'five', colors: ['#e63946', '#a8dadc', '#457b9d', '#f1faee', '#264653'], sound: { cyl: 4, idle: 800, red: 6200, tone: .85 } },
  { id: 'mountaineer', name: 'Mountaineer 4x4', cls: 'Off-Road', tpl: 'offroad', L: 4.75, W: 1.98, H: 1.96, R: .43, WB: 2.85, FO: .8, price: 62000, kw: 280, kg: 2400, top: 190, drive: 'AWD', grip: .95, offroad: 1, light: 'round', tail: 'tall', wheel: 'steel', rack: 1, spare: 1, colors: ['#556b2f', '#d2b48c', '#1c1c1c', '#f5f5f5', '#c2410c'], sound: { cyl: 6, idle: 700, red: 5500, tone: .7 } },
  { id: 'ironhide', name: 'Ironhide 2500 HD', cls: 'Truck', tpl: 'pickup', L: 5.95, W: 2.05, H: 1.98, R: .43, WB: 3.75, FO: 1.0, price: 64000, kw: 330, kg: 2900, top: 185, drive: 'AWD', grip: .92, offroad: 1, light: 'tall', tail: 'tall', wheel: 'steel', chrome: 1, colors: ['#8b0000', '#1a1a1a', '#e5e5e5', '#2f4f4f'], sound: { cyl: 8, idle: 600, red: 5200, tone: .6, diesel: 1 } },
  { id: 'prairie', name: 'Prairie Hauler', cls: 'Truck', tpl: 'pickup', L: 5.45, W: 1.95, H: 1.86, R: .39, WB: 3.4, FO: .95, price: 38000, kw: 230, kg: 2200, top: 190, drive: 'RWD', grip: .9, offroad: 1, light: 'tall', tail: 'tall', wheel: 'five', colors: ['#2a5caa', '#c0c0c0', '#ffffff', '#7a5c3e'], sound: { cyl: 6, idle: 700, red: 5800, tone: .75 } },
  { id: 'courier', name: 'Courier Panel Van', cls: 'Van', tpl: 'van', L: 5.35, W: 2.0, H: 2.4, R: .36, WB: 3.3, FO: .85, price: 32000, kw: 120, kg: 2400, top: 160, drive: 'RWD', grip: .82, light: 'tall', tail: 'tall', wheel: 'steel', colors: ['#ffffff', '#cfd8dc', '#ffeb3b'], sound: { cyl: 4, idle: 700, red: 4800, tone: .65, diesel: 1 } },
  { id: 'mover', name: 'Family Mover Minivan', cls: 'Van', tpl: 'minivan', L: 5.15, W: 1.98, H: 1.78, R: .35, WB: 3.05, FO: .95, price: 36000, kw: 210, kg: 2050, top: 200, drive: 'FWD', grip: .9, light: 'swept', tail: 'tall', wheel: 'cover', colors: ['#5e6472', '#e9ecef', '#9a031e', '#1d3557'], sound: { cyl: 6, idle: 750, red: 6000, tone: .85 } },
  // --- emergency
  { id: 'police', name: 'Vice Bay PD Cruiser', cls: 'Emergency', tpl: 'sedan', L: 5.05, W: 1.92, H: 1.48, R: .35, WB: 2.98, FO: .95, price: 0, kw: 380, kg: 1850, top: 270, drive: 'RWD', grip: 1.05, light: 'swept', tail: 'pair', wheel: 'steel', police: 1, colors: ['#111111'], sound: { cyl: 8, idle: 700, red: 6500, tone: .8 } },
  { id: 'policesuv', name: 'VBPD Interceptor SUV', cls: 'Emergency', tpl: 'suv', L: 5.05, W: 2.0, H: 1.78, R: .4, WB: 3.0, FO: .9, price: 0, kw: 300, kg: 2200, top: 240, drive: 'AWD', grip: 1.0, light: 'swept', tail: 'bar', wheel: 'steel', police: 1, colors: ['#111111'], sound: { cyl: 6, idle: 700, red: 6200, tone: .8 } },
  { id: 'ambulance', name: 'Vice Bay EMS Ambulance', cls: 'Emergency', tpl: 'van', L: 6.2, W: 2.2, H: 2.75, R: .4, WB: 3.8, FO: .9, price: 0, kw: 220, kg: 3800, top: 160, drive: 'RWD', grip: .82, light: 'tall', tail: 'tall', wheel: 'steel', ambulance: 1, colors: ['#ffffff'], sound: { cyl: 8, idle: 650, red: 4800, tone: .6, diesel: 1 } },
  // --- motorcycles
  { id: 'shrike', name: 'Shrike 1000RR', cls: 'Motorcycle', bike: 'sport', L: 2.05, W: .72, H: 1.15, R: .31, WB: 1.42, price: 28000, kw: 150, kg: 200, top: 299, drive: 'RWD', grip: 1.1, colors: ['#d50000', '#0d47a1', '#111', '#f5f5f5', '#00a86b'], sound: { cyl: 4, idle: 1200, red: 14000, tone: 1.6 } },
  { id: 'cruiser', name: 'Iron Cruiser 1800', cls: 'Motorcycle', bike: 'cruiser', L: 2.45, W: .95, H: 1.15, R: .33, WB: 1.68, price: 22000, kw: 70, kg: 330, top: 190, drive: 'RWD', grip: .95, colors: ['#1a1a1a', '#5d0f0f', '#c0a060', '#2f3e46'], sound: { cyl: 2, idle: 750, red: 5500, tone: .65, lope: 2 } },
  { id: 'dirt', name: 'Sandstorm MX450', cls: 'Motorcycle', bike: 'dirt', L: 2.18, W: .82, H: 1.25, R: .36, WB: 1.48, price: 9500, kw: 40, kg: 115, top: 150, drive: 'RWD', grip: .9, offroad: 1, colors: ['#ff6d00', '#1565c0', '#2e7d32', '#ffd600'], sound: { cyl: 1, idle: 1500, red: 11000, tone: 1.4 } },
  { id: 'scooter', name: 'Vespetta 150 Scooter', cls: 'Motorcycle', bike: 'scooter', L: 1.8, W: .7, H: 1.12, R: .22, WB: 1.3, price: 4200, kw: 9, kg: 115, top: 95, drive: 'RWD', grip: .85, colors: ['#9fd8cb', '#f7cac9', '#fbe7a1', '#e63946'], sound: { cyl: 1, idle: 1800, red: 8500, tone: 1.3 } },
  // --- boats
  { id: 'speedboat', name: 'Riviera Speedboat', cls: 'Boat', boat: 'speed', L: 8.2, W: 2.6, H: 1.5, price: 145000, kw: 450, kg: 2600, top: 110, colors: ['#f4f1ea', '#0b3d91', '#7a1f1f'], sound: { cyl: 8, idle: 600, red: 5500, tone: .7 } },
  { id: 'jetski', name: 'WaveRunner Jet Ski', cls: 'Boat', boat: 'jetski', L: 3.3, W: 1.2, H: 1.15, price: 14000, kw: 120, kg: 380, top: 105, colors: ['#ffd400', '#00b4d8', '#e63946'], sound: { cyl: 3, idle: 1200, red: 8000, tone: 1.2 } },
];
export const byId = Object.fromEntries(CATALOG.map(c => [c.id, c]));

// ------------------------------------------------------------------ spline helpers
function curve(pts) { // monotone-ish Catmull-Rom over sorted x
  return (x) => {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (x <= b[0]) {
        const p0 = pts[Math.max(0, i - 1)], p3 = pts[Math.min(pts.length - 1, i + 2)];
        const t = (x - a[0]) / (b[0] - a[0] || 1);
        const m1 = (b[1] - p0[1]) / ((b[0] - p0[0]) || 1) * (b[0] - a[0]) * 0.5;
        const m2 = (p3[1] - a[1]) / ((p3[0] - a[0]) || 1) * (b[0] - a[0]) * 0.5;
        const t2 = t * t, t3 = t2 * t;
        return (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * m2;
      }
    }
    return pts[pts.length - 1][1];
  };
}

// ------------------------------------------------------------------ car paint material
export function makePaintMaterial(spec, P, color) {
  const physical = G.engine && G.engine.preset && G.engine.preset.physical;
  const params = { color: new THREE.Color(color), roughness: .3, metalness: .55, envMapIntensity: 1.25 };
  const mat = physical ? new THREE.MeshPhysicalMaterial({ ...params, clearcoat: 1, clearcoatRoughness: .04 }) : new THREE.MeshStandardMaterial({ ...params, roughness: .22 });
  mat.userData.u = {
    uXf1: { value: P.xf1 }, uXr1: { value: P.xr1 }, uXf0: { value: P.xf0 }, uXr0: { value: P.xr0 }, uBx: { value: P.bx },
    uRearGlass: { value: P.rearSideGlass }, uClad: { value: P.clad }, uRide: { value: P.rideH }, uBelt: { value: P.beltAvg },
    uInterior: { value: 0 }, uDirt: { value: 0 }, uStripe: { value: spec.stripes ? 1 : 0 }, uTaxi: { value: spec.taxi ? 1 : 0 }, uPolice: { value: spec.police ? 1 : 0 },
    uSeam: { value: new THREE.Vector2(P.xf0 - 0.08, P.bx) }, uWet: G.U.uWet, uL: { value: P.L }, uAmb: { value: spec.ambulance ? 1 : 0 },
  };
  mat.customProgramCacheKey = () => 'carpaint' + (physical ? 'p' : 's');
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, mat.userData.u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aCar; varying vec3 vCar; varying vec3 vLoc; varying vec3 vLN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCar = aCar; vLoc = position; vLN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uXf1, uXr1, uXf0, uXr0, uBx, uRearGlass, uClad, uRide, uBelt, uInterior, uDirt, uStripe, uTaxi, uPolice, uWet, uL, uAmb; uniform vec2 uSeam;
        varying vec3 vCar; varying vec3 vLoc; varying vec3 vLN;
        float cRough, cMetal, cCoat; float cGlass;
        vec3 carSurface(vec3 paint){
          cRough = -1.; cMetal = -1.; cCoat = 1.; cGlass = 0.;
          float x = vLoc.x, y = vLoc.y, z = vLoc.z; float ring = vCar.y; vec3 n = normalize(vLN);
          vec3 black = vec3(.015), trim = vec3(.03);
          if (vCar.x > .5) { // glasshouse
            bool side = ring < .3 || ring > .7; bool corner = (ring >= .3 && ring < .4) || (ring > .6 && ring <= .7); bool top = !side && !corner;
            bool glass = true; vec3 c = paint;
            if (x > uXf1) { // windshield zone
              if (corner && x < uXf0 - .04) { glass = false; c = paint; }       // A-pillar
              if (side && x > uXf0 - .25) { glass = false; c = paint; }
            } else if (x > uXr1) { // roof zone
              if (top || corner) { glass = false; c = paint; }
              if (side && abs(x - uBx) < .07) { glass = false; c = black; cRough = .4; cMetal = 0.; } // B-pillar
            } else { // rear zone
              if (side && uRearGlass < .5 && x < uXr1 + .15) { glass = false; c = paint; } // C-pillar
            }
            if (side && glass && (ring < .025 || ring > .975)) { glass = false; c = black; cRough=.3; cMetal = 0.; } // window seal
            if (glass) { cGlass = 1.; cRough = .04; cMetal = .3; c = vec3(.012,.016,.02); }
            if (uPolice > .5 && !glass) c = (top || corner) ? vec3(.92) : c;
            if (uAmb > .5 && !glass) c = vec3(.95);
            return c;
          }
          vec3 c = paint;
          // door seams, cladding, stripes, dirt
          bool sideF = abs(n.z) > .55;
          if (sideF && y > uRide + .12 && y < uBelt - .02 && (abs(x - uSeam.x) < .012 || abs(x - uSeam.y) < .012)) c = vec3(.01);
          if (uClad > .5 && y < uRide + .2) { c = vec3(.04); cRough = .7; cMetal = 0.; cCoat = 0.; }
          if (uStripe > .5 && abs(z) < .2 && abs(z) > .06 && n.y > .3) c = vec3(.95);
          if (uTaxi > .5 && sideF && abs(y - (uRide + .45)) < .04) c = vec3(.02);
          if (uPolice > .5) { if (sideF && y > uRide + .2 && x > uL*.28 && x < uL*.72) c = vec3(.92); if (n.y > .6 && x > uL*.55) c = vec3(.92); }
          if (uAmb > .5) { c = vec3(.95); if (sideF && abs(y - 1.1) < .1) c = vec3(.85,.05,.05); }
          float dirt = uDirt * smoothstep(uRide + .5, uRide, y);
          c = mix(c, vec3(.18,.15,.12), dirt); cRough = mix(cRough, .9, dirt);
          return c;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = carSurface(diffuseColor.rgb);
        if (uInterior > .5 && cGlass > .5) discard;
        if (!gl_FrontFacing) { diffuseColor.rgb = vec3(.05); cGlass = 0.; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = cRough < 0. ? roughness : cRough; roughnessFactor = mix(roughnessFactor, .1, uWet*.3);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = cMetal < 0. ? metalness : cMetal;');
    if (physical) sh.fragmentShader = sh.fragmentShader.replace('#include <clearcoat_normal_fragment_begin>', '#include <clearcoat_normal_fragment_begin>').replace('material.clearcoat = clearcoat;', 'material.clearcoat = clearcoat * cCoat;');
  };
  mat.side = THREE.DoubleSide;
  return mat;
}

// ------------------------------------------------------------------ body loft
function buildBody(spec) {
  const t = TPL[spec.tpl]; const L = spec.L, W = spec.W, H = spec.H, R = spec.R;
  const top = curve(t.top.map(([x, y]) => [x * L, y * H]));
  const rideH = spec.ride ?? (t.clad ? R * 0.62 : R * 0.42);
  const xr = spec.FO !== undefined ? L - spec.FO - spec.WB : L * 0.2;   // rear axle
  const xfw = xr + spec.WB;                                               // front axle
  const archR = R + 0.07;
  const rf = t.roof; const xr0 = rf[0][0] * L, xf0 = rf[rf.length - 1][0] * L;
  const roofPts = [[xr0, top(xr0)], ...rf.slice(1, -1).map(([x, y]) => [x * L, y * H]), [xf0, top(xf0)]];
  const roof = curve(roofPts);
  const xr1 = rf[1][0] * L, xf1 = rf[rf.length - 2][0] * L;
  const bx = xr1 + (xf1 - xr1) * 0.42;
  const halfW = (x) => {
    const w = W / 2; let r = w;
    const dF = L - x, dR = x;
    if (dF < t.rcF) r = w - t.rcF + Math.sqrt(Math.max(0, t.rcF * t.rcF - (t.rcF - dF) ** 2));
    if (dR < t.rcR) r = Math.min(r, w - t.rcR + Math.sqrt(Math.max(0, t.rcR * t.rcR - (t.rcR - dR) ** 2)));
    const fl = t.flare * (Math.exp(-(((x - xr) / 0.75) ** 2)) + 0.6 * Math.exp(-(((x - xfw) / 0.7) ** 2))) - t.flare * 0.5;
    return Math.max(0.05, r + fl * w * 0.9 - (x > xr0 && x < xf0 ? 0 : 0));
  };
  const bottom = (x) => {
    const lift = Math.min(0.16, Math.max(0, (top(L - 0.1) - rideH) * 0.25));
    let b = rideH + Math.min(0.1, lift) * (1 - smooth(0, 0.35, x)) + lift * (1 - smooth(0, 0.45, L - x));
    for (const xw of [xr, xfw]) { const d = Math.abs(x - xw); if (d < archR) b = Math.max(b, R + Math.sqrt(archR * archR - d * d) * 0.98); }
    return b;
  };
  // stations: denser near ends and arches
  const xs = [];
  const S = 70;
  for (let i = 0; i <= S; i++) { const u = i / S; xs.push(L * (0.5 - 0.5 * Math.cos(Math.PI * u))); }
  for (const xw of [xr, xfw]) for (let k = -6; k <= 6; k++) xs.push(xw + k / 6 * archR);
  xs.push(xr0, xf0, xr1, xf1);
  xs.sort((a, b) => a - b);
  const xsU = xs.filter((v, i) => i === 0 || v - xs[i - 1] > 0.01);
  const RN = 28, n = t.n;
  const pos = [], car = [], idx = [];
  const ring = (x) => {
    const tt = top(x), bb = Math.min(bottom(x), tt - 0.05), w = halfW(x);
    const yc = (tt + bb) / 2, hh = (tt - bb) / 2;
    const out = [];
    for (let k = 0; k < RN; k++) {
      const th = k / RN * Math.PI * 2 - Math.PI / 2;
      const c = Math.cos(th), s = Math.sin(th);
      const zN = Math.sign(c) * Math.pow(Math.abs(c), 2 / n), yN = Math.sign(s) * Math.pow(Math.abs(s), 2 / n);
      const tuck = 1 - 0.07 * Math.max(0, yN) - 0.05 * Math.max(0, -yN);
      out.push([x, yc + hh * yN, w * zN * tuck]);
    }
    return { out, hh, w, tt };
  };
  let base = 0;
  const rings = xsU.map(ring);
  rings.forEach(r => { for (const p of r.out) { pos.push(...p); car.push(0, 0, 0); } });
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < RN; k++) {
    const a = i * RN + k, b = i * RN + (k + 1) % RN, c = (i + 1) * RN + k, d = (i + 1) * RN + (k + 1) % RN;
    idx.push(a, c, b, b, c, d);
  }
  // caps
  for (const [ri, flip] of [[0, true], [rings.length - 1, false]]) {
    const r = rings[ri]; const ci = pos.length / 3; const x = xsU[ri];
    pos.push(x + (flip ? -0.015 : 0.015), (r.tt + bottom(x)) / 2, 0); car.push(0, 0, 0);
    for (let k = 0; k < RN; k++) { const a = ri * RN + k, b = ri * RN + (k + 1) % RN; if (flip) idx.push(ci, a, b); else idx.push(ci, b, a); }
  }
  // glasshouse
  const gStart = pos.length / 3;
  const gx = xsU.filter(x => x >= xr0 && x <= xf0);
  const GN = 18;
  const gRings = [];
  for (const x of gx) {
    const r = ring(x); const tt = r.tt; const roofY = Math.max(roof(x), tt);
    const delta = Math.min(0.06, r.hh * 0.5);
    const wb = 0.97 * r.w * Math.pow(Math.max(0, 1 - Math.pow(1 - delta / Math.max(r.hh, 0.01), n)), 1 / n) * 0.95;
    const y0 = tt - delta, y1 = roofY;
    const hgt = Math.max(0, y1 - y0);
    const wt = Math.max(0.05, wb * t.tg);
    const rr = Math.min(0.12, hgt * 0.35);
    const pts = [];
    // right side (ring 0 -> .3), corner (.3 -> .4), top (.4 -> .6), mirror
    const side = (s) => { const out = []; for (let k = 0; k <= 4; k++) { const u = k / 4; out.push([s * (wb + (wt - wb) * u), y0 + (hgt - rr) * u, u * 0.3]); } for (let k = 1; k <= 3; k++) { const a = k / 3 * Math.PI / 2; out.push([s * (wt - rr + Math.cos(a) * rr - (1 - Math.cos(a)) * 0), y1 - rr + Math.sin(a) * rr, 0.3 + k / 3 * 0.1]); } return out; };
    const R1 = side(1), L1 = side(-1).reverse().map(p => [p[0], p[1], 1 - p[2]]);
    const crown = hgt * 0.02;
    const topPts = []; for (let k = 1; k <= 3; k++) { const u = k / 4; const zz = (wt - rr) * (1 - 2 * u); topPts.push([zz, y1 + crown * (1 - Math.abs(1 - 2 * u)), 0.4 + u * 0.2]); }
    for (const p of [...R1, ...topPts, ...L1]) pts.push(p);
    gRings.push(pts.map(p => [x, p[1], p[0], p[2]]));
  }
  const GR = gRings[0].length;
  for (const rg of gRings) for (const p of rg) { pos.push(p[0], p[1], p[2]); car.push(1, p[3], 0); }
  for (let i = 0; i < gRings.length - 1; i++) for (let k = 0; k < GR - 1; k++) {
    const a = gStart + i * GR + k, b = a + 1, c = gStart + (i + 1) * GR + k, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aCar', new THREE.Float32BufferAttribute(car, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const beltAvg = top((xr0 + xf0) / 2);
  return { geo, P: { L, W, H, R, xr, xfw, xr0, xf0, xr1, xf1, bx, rideH, beltAvg, rearSideGlass: t.rearSideGlass ?? 1, clad: t.clad ? 1 : 0, top, halfW, bottom, roof }, t };
}

// ------------------------------------------------------------------ shared materials
let M = null;
function mats() {
  if (M) return M;
  M = {
    tire: new THREE.MeshStandardMaterial({ color: 0x121212, roughness: .92 }),
    rim: new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: .25, metalness: 1 }),
    rimDark: new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: .35, metalness: .9 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .08, metalness: 1 }),
    disc: new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: .5, metalness: .9 }),
    caliper: new THREE.MeshStandardMaterial({ color: 0xd11a1a, roughness: .4, metalness: .3 }),
    black: new THREE.MeshStandardMaterial({ color: 0x0a0a0b, roughness: .55 }),
    plastic: new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: .7 }),
    interior: new THREE.MeshStandardMaterial({ color: 0x2a2522, roughness: .8 }),
    leather: new THREE.MeshStandardMaterial({ color: 0x3b2a22, roughness: .6 }),
    plate: new THREE.MeshStandardMaterial({ map: plateTex(), roughness: .5 }),
    grille: new THREE.MeshStandardMaterial({ map: grilleTex(), color: 0x888888, roughness: .5, metalness: .6 }),
    glassClear: new THREE.MeshStandardMaterial({ color: 0x223040, roughness: .05, metalness: .3, transparent: true, opacity: .45 }),
    lens: new THREE.MeshStandardMaterial({ color: 0x9aa4ad, roughness: .05, metalness: .5 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: .9 }),
  };
  return M;
}
function plateTex() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.fillStyle = '#f4f4f0'; x.fillRect(0, 0, 256, 64); x.strokeStyle = '#1b3a6b'; x.lineWidth = 4; x.strokeRect(3, 3, 250, 58);
  x.fillStyle = '#1b3a6b'; x.font = 'bold 13px sans-serif'; x.textAlign = 'center'; x.fillText('VICE BAY', 128, 17);
  x.fillStyle = '#111'; x.font = 'bold 34px monospace'; x.fillText('OW 2026', 128, 52);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function grilleTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  x.fillStyle = '#050505'; x.fillRect(0, 0, 64, 64); x.strokeStyle = '#6a6a6a'; x.lineWidth = 2;
  for (let i = -64; i < 128; i += 8) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 64, 64); x.stroke(); x.beginPath(); x.moveTo(i + 64, 0); x.lineTo(i, 64); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 2); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ------------------------------------------------------------------ wheels
const wheelCache = new Map();
export function wheelGeos(R, TW, style) {
  const key = R.toFixed(2) + TW.toFixed(2) + style;
  if (wheelCache.has(key)) return wheelCache.get(key);
  // tyre: lathe of a rounded profile, axis along Y then rotated to Z
  const prof = []; const rr = R * 0.66, sw = TW / 2;
  for (let k = 0; k <= 12; k++) { const a = -Math.PI / 2 + k / 12 * Math.PI; prof.push(new THREE.Vector2(R - 0.035 + Math.cos(a) * 0.035 - (1 - Math.cos(a)) * 0.01, Math.sin(a) * sw)); }
  prof.unshift(new THREE.Vector2(rr, -sw * 0.92)); prof.push(new THREE.Vector2(rr, sw * 0.92));
  const tire = new THREE.LatheGeometry(prof, 28).rotateX(Math.PI / 2);
  // rim
  const parts = [];
  const barrel = new THREE.CylinderGeometry(rr, rr, TW * 0.85, 24, 1, true).rotateX(Math.PI / 2); parts.push(barrel);
  const face = new THREE.RingGeometry(rr * 0.82, rr, 24); face.translate(0, 0, sw * 0.8); parts.push(face);
  const hub = new THREE.CylinderGeometry(rr * 0.2, rr * 0.24, 0.06, 12).rotateX(Math.PI / 2); hub.translate(0, 0, sw * 0.78); parts.push(hub);
  const spokes = style === 'multi' ? 10 : style === 'steel' ? 0 : style === 'cover' ? 0 : style === 'aero' ? 5 : 5;
  for (let s = 0; s < spokes; s++) {
    const w = style === 'multi' ? 0.035 : style === 'aero' ? 0.12 : 0.075;
    const g = new THREE.BoxGeometry(w, rr * 0.72, 0.04); g.translate(0, rr * 0.5, 0);
    if (style !== 'aero') g.rotateZ(0.06);
    g.rotateZ(s / spokes * Math.PI * 2); g.translate(0, 0, sw * 0.74 - (style === 'multi' ? 0 : 0.01)); parts.push(g);
  }
  if (spokes === 0) { const disc = new THREE.CircleGeometry(rr * 0.85, 24); disc.translate(0, 0, sw * 0.7); parts.push(disc); for (let s = 0; s < 6; s++) { const h = new THREE.CircleGeometry(rr * 0.12, 10); h.translate(Math.cos(s) * rr * 0.55, Math.sin(s) * rr * 0.55, sw * 0.71); parts.push(h); } }
  const rim = mergeGeometries(parts.map(p => { p.deleteAttribute('uv'); return p.index ? p.toNonIndexed() : p; }));
  const disc = new THREE.CylinderGeometry(rr * 0.8, rr * 0.8, 0.03, 20).rotateX(Math.PI / 2); disc.translate(0, 0, sw * 0.35);
  const cal = new THREE.BoxGeometry(0.12, rr * 0.55, 0.08); cal.translate(-rr * 0.6, rr * 0.25, sw * 0.42);
  const out = { tire, rim, disc, cal };
  wheelCache.set(key, out); return out;
}

function makeWheel(R, TW, style, opts = {}) {
  const m = mats(); const g = wheelGeos(R, TW, style);
  const spin = new THREE.Group();
  spin.add(new THREE.Mesh(g.tire, m.tire));
  spin.add(new THREE.Mesh(g.rim, style === 'steel' ? m.rimDark : (opts.chrome ? m.chrome : style === 'aero' ? m.rimDark : m.rim)));
  spin.add(new THREE.Mesh(g.disc, m.disc));
  const steer = new THREE.Group(); steer.add(spin);
  if (!opts.noCaliper) { const c = new THREE.Mesh(g.cal, opts.caliper ? new THREE.MeshStandardMaterial({ color: opts.caliper, roughness: .4 }) : m.caliper); steer.add(c); }
  steer.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
  return { steer, spin };
}

// ------------------------------------------------------------------ lights
function lightMat(color, base = 0.0) { return new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: base, roughness: .1, metalness: .2 }); }

// ------------------------------------------------------------------ build full car
const bodyCache = new Map();
export function buildVehicle(spec, color) {
  if (spec.bike) return buildBike(spec, color);
  if (spec.boat) return buildBoat(spec, color);
  const m = mats();
  let B = bodyCache.get(spec.id);
  if (!B) { B = buildBody(spec); bodyCache.set(spec.id, B); }
  const { P, t } = B;
  color = color || spec.colors[0];
  const root = new THREE.Group(); root.name = spec.id;
  const susp = new THREE.Group(); root.add(susp);    // pitch/roll from suspension
  const inner = new THREE.Group(); inner.rotation.y = -Math.PI / 2; susp.add(inner);
  const offset = new THREE.Group(); offset.position.x = -(P.xr + P.xfw) / 2; inner.add(offset); // centre between axles
  const paint = makePaintMaterial(spec, P, color);
  const body = new THREE.Mesh(B.geo, paint); body.castShadow = true; body.receiveShadow = true; offset.add(body);
  const L = P.L, W = P.W;
  const lights = { head: lightMat(0xfff4e0, 0.3), tail: lightMat(0xff1a10, 0.6), brake: 0, indL: lightMat(0xff9a00, 0), indR: lightMat(0xff9a00, 0), rev: lightMat(0xffffff, 0) };
  const add = (geo, mat, x, y, z, shadow = false) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = shadow; offset.add(o); return o; };
  // headlights
  const xh = L - Math.min(0.22, t.rcF * 0.4), yh = P.top(L - 0.3) - 0.09, zh = P.halfW(xh) - 0.18;
  const lg = spec.light;
  for (const s of [-1, 1]) {
    if (lg === 'round' || lg === 'round2') {
      const g = new THREE.SphereGeometry(lg === 'round2' ? 0.09 : 0.11, 16, 10); g.scale(0.5, 1, 1);
      add(g, lights.head, xh + 0.02, yh, s * (zh - 0.05)); if (lg === 'round2') add(g, lights.head, xh + 0.03, yh, s * (zh - 0.27));
      add(new THREE.TorusGeometry(0.11, 0.015, 6, 16).rotateY(Math.PI / 2), m.chrome, xh + 0.03, yh, s * (zh - 0.05));
    } else if (lg === 'quad') {
      for (const dz of [0, 0.2]) { const g = new THREE.SphereGeometry(0.075, 12, 8); g.scale(0.5, 1, 1); add(g, lights.head, xh + .01, yh, s * (zh - dz)); }
    } else {
      const g = new THREE.SphereGeometry(0.5, 16, 8); const sx = 0.1, sy = lg === 'slim' ? 0.045 : lg === 'tall' ? 0.13 : 0.075, sz = lg === 'slim' ? 0.26 : 0.22;
      g.scale(sx * 2, sy * 2, sz * 2); const o = add(g, lights.head, xh - 0.02, yh, s * (zh - 0.06)); o.rotation.y = s * 0.35; if (lg === 'swept') o.rotation.x = s * -0.15;
      const lens = new THREE.SphereGeometry(0.5, 16, 8); lens.scale(sx * 2.2, sy * 2.4, sz * 2.15); const lo = add(lens, m.glassClear, xh - 0.02, yh, s * (zh - 0.06)); lo.rotation.y = s * 0.35;
    }
    // indicator
    const ig = new THREE.BoxGeometry(0.05, 0.035, 0.12); add(ig, s < 0 ? lights.indL : lights.indR, xh - 0.06, yh - 0.1, s * (zh + 0.02));
  }
  // grille + lower intake
  const yg = P.bottom(L - 0.05) + 0.12;
  const gw = spec.tpl === 'super' ? P.halfW(L - 0.05) * 1.2 : W * 0.42, gh = spec.tpl === 'super' ? 0.12 : spec.tpl === 'offroad' || spec.tpl === 'pickup' || spec.tpl === 'van' ? 0.42 : spec.tpl === 'suv' ? 0.3 : 0.2;
  const grilleY = spec.tpl === 'super' ? yg + 0.03 : Math.min(P.top(L - 0.1) - gh / 2 - 0.06, yg + gh / 2 + 0.12);
  add(new THREE.BoxGeometry(0.06, gh, gw), m.grille, L - 0.03, grilleY, 0);
  if (spec.chrome) add(new THREE.BoxGeometry(0.07, gh + 0.04, gw + 0.04).translate(-0.005, 0, 0), m.chrome, L - 0.035, grilleY, 0).scale.set(1, 1, 1);
  add(new THREE.BoxGeometry(0.05, 0.06, P.halfW(L - 0.05) * 1.6), m.plastic, L - 0.04, yg - 0.03, 0);
  // plates
  if (spec.tpl !== 'super') add(new THREE.BoxGeometry(0.02, 0.11, 0.52), m.plate, L - 0.01, yg + 0.06, 0);
  const rearPlate = add(new THREE.BoxGeometry(0.02, 0.11, 0.52), m.plate, 0.0, P.bottom(0.05) + 0.22, 0); rearPlate.rotation.y = Math.PI;
  // tail lights
  const xt = 0.035, yt = P.top(0.12) - 0.1, zt = P.halfW(0.1) - 0.12;
  const tl = spec.tail;
  if (tl === 'bar') add(new THREE.BoxGeometry(0.05, 0.06, zt * 2 + 0.1), lights.tail, xt, yt, 0);
  for (const s of [-1, 1]) {
    if (tl === 'round4' || tl === 'quad') for (const dz of [0, 0.22]) { const g = new THREE.CylinderGeometry(0.07, 0.07, 0.04, 16).rotateZ(Math.PI / 2); add(g, lights.tail, xt, yt, s * (zt - dz)); }
    else if (tl === 'tall') add(new THREE.BoxGeometry(0.05, 0.38, 0.12), lights.tail, xt + 0.01, yt - 0.1, s * (zt + 0.02));
    else if (tl === 'tri') for (let k = 0; k < 3; k++) add(new THREE.BoxGeometry(0.05, 0.12, 0.055), lights.tail, xt, yt, s * (zt - k * 0.08));
    else add(new THREE.BoxGeometry(0.05, 0.08, 0.32), lights.tail, xt, yt, s * (zt - 0.1));
    add(new THREE.BoxGeometry(0.05, 0.04, 0.08), lights.rev, xt, yt - 0.09, s * (zt - 0.3));
  }
  // mirrors
  for (const s of [-1, 1]) {
    const mx = P.xf0 - 0.32, my = P.top(mx) + 0.1, mz = s * (P.halfW(mx) * 0.93 + 0.08);
    const mg = new THREE.SphereGeometry(0.5, 10, 8); mg.scale(0.11, 0.09, 0.17);
    add(mg, paint, mx, my, mz, true);
    add(new THREE.BoxGeometry(0.04, 0.03, 0.1), m.black, mx + 0.02, my - 0.05, mz - s * 0.08);
  }
  // exhausts
  const nx = spec.sound && spec.sound.electric ? 0 : (spec.cls === 'Muscle' || spec.cls === 'Supercar' || spec.cls === 'Hypercar') ? 2 : 1;
  for (let k = 0; k < nx; k++) for (const s of (nx === 2 ? [-1, 1] : [1])) { const g = new THREE.CylinderGeometry(0.045, 0.05, 0.25, 12).rotateZ(Math.PI / 2); add(g, m.chrome, 0.05, P.rideH + 0.12, s * (0.35 + k * 0.12)); }
  // wing / spoiler
  if (spec.wing) {
    const wx = 0.25, wy = P.top(wx) + (spec.tpl === 'super' ? 0.22 : 0.18);
    add(new THREE.BoxGeometry(0.32, 0.025, W * 0.86), paint, wx, wy, 0, true);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.08, wy - P.top(wx), 0.03), m.black, wx + 0.02, (wy + P.top(wx)) / 2, s * W * 0.3);
  }
  // pickup bed
  if (t.bed) {
    const x0 = t.bed[0] * L, x1 = t.bed[1] * L, yb = P.top((x0 + x1) / 2);
    add(new THREE.BoxGeometry(x1 - x0, 0.04, W * 0.84), m.black, (x0 + x1) / 2, yb - 0.02, 0);
    add(new THREE.BoxGeometry(x1 - x0, 0.45, W * 0.82), m.plastic, (x0 + x1) / 2, yb - 0.24, 0);
  }
  // roof rack / spare / light bar
  if (spec.rack) { const x0 = P.xr1 + 0.1, x1 = P.xf1 - 0.1, y = P.roof((x0 + x1) / 2) + 0.08; add(new THREE.BoxGeometry(x1 - x0, 0.04, W * 0.7), m.black, (x0 + x1) / 2, y, 0); for (const s of [-1, 1]) add(new THREE.BoxGeometry(x1 - x0, 0.06, 0.04), m.black, (x0 + x1) / 2, y + 0.04, s * W * 0.35); }
  if (spec.spare) add(new THREE.CylinderGeometry(P.R * 0.95, P.R * 0.95, 0.25, 20).rotateZ(Math.PI / 2), m.tire, -0.12, P.R + 0.45, 0, true);
  let siren = null;
  if (spec.police || spec.ambulance) {
    const x = (P.xr1 + P.xf1) / 2 + 0.2, y = P.roof(x) + 0.06;
    const red = lightMat(0xff0010, 0), blue = lightMat(spec.ambulance ? 0xff0010 : 0x0040ff, 0);
    add(new THREE.BoxGeometry(0.28, 0.1, W * 0.75), m.black, x, y, 0);
    add(new THREE.BoxGeometry(0.24, 0.09, W * 0.33), red, x, y + 0.03, -W * 0.19);
    add(new THREE.BoxGeometry(0.24, 0.09, W * 0.33), blue, x, y + 0.03, W * 0.19);
    if (spec.police) add(new THREE.BoxGeometry(0.06, 0.3, W * 0.7), m.black, L + 0.05, P.bottom(L) + 0.2, 0); // push bar
    siren = { red, blue };
  }
  if (spec.taxi) { const x = (P.xr1 + P.xf1) / 2, y = P.roof(x) + 0.1; add(new THREE.BoxGeometry(0.22, 0.16, 0.6), lightMat(0xffe9a0, 0.6), x, y, 0); }
  if (spec.ambulance) { add(new THREE.BoxGeometry(L * 0.6, 0.6, 0.02), new THREE.MeshStandardMaterial({ color: 0xffffff, map: crossTex() }), L * 0.35, P.H * 0.65, W / 2 + 0.01); }
  // interior: seats, dash, steering wheel (seen in cockpit view and through the glass)
  const sx = P.xr1 + (P.xf1 - P.xr1) * 0.45, beltY = P.top(sx);
  const seatH = beltY - P.rideH - 0.15;
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.5, 0.12, 0.48), m.leather, sx, P.rideH + 0.3, s * 0.38);
    const back = add(new THREE.BoxGeometry(0.12, 0.62, 0.46), m.leather, sx - 0.25, P.rideH + 0.62, s * 0.38); back.rotation.z = 0.25;
  }
  if (spec.tpl !== 'super' && spec.tpl !== 'coupe' && spec.tpl !== 'gt') add(new THREE.BoxGeometry(0.45, 0.5, W * 0.8), m.leather, P.xr1 + 0.15, P.rideH + 0.45, 0);
  add(new THREE.BoxGeometry(0.4, 0.22, W * 0.82), m.interior, P.xf0 - 0.3, beltY - 0.05, 0);
  const wheelG = new THREE.Group(); wheelG.position.set(P.xf0 - 0.62, beltY + 0.0, -0.38); wheelG.rotation.z = 1.1; offset.add(wheelG);
  const steering = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.022, 8, 24).rotateY(Math.PI / 2), m.black); wheelG.add(steering);
  wheelG.add(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.05), m.black));
  // gauges glow
  const gauge = lightMat(0x40c8ff, 0.8); add(new THREE.BoxGeometry(0.02, 0.08, 0.3), gauge, P.xf0 - 0.48, beltY + 0.07, -0.38);
  // wheels
  const TW = spec.tpl === 'super' ? 0.3 : spec.tpl === 'offroad' || spec.tpl === 'pickup' ? 0.3 : 0.24;
  const wz = W / 2 - TW / 2 - 0.03;
  const wheels = [];
  for (const [x, front] of [[P.xfw, true], [P.xr, false]]) for (const s of [-1, 1]) {
    const w = makeWheel(P.R, TW * (front ? 0.92 : 1), spec.wheel, { chrome: spec.chrome && spec.wheel !== 'steel', caliper: spec.cls === 'Hypercar' ? '#ffc400' : undefined, noCaliper: spec.wheel === 'steel' || spec.wheel === 'cover' });
    w.steer.position.set(x, P.R, s * wz);
    if (s < 0) w.steer.rotation.y = Math.PI; // mirror rims to face outward
    offset.add(w.steer);
    wheels.push({ ...w, front, side: s, x, baseY: P.R });
  }
  root.traverse(o => { if (o.isMesh && o !== body) o.receiveShadow = true; });
  const lod = optimizeVehicle(offset, body, lights, wheels, P, spec);
  return {
    root, susp, body, paint, lights, wheels, steering: wheelG, siren, spec, P, lod,
    dims: { L: P.L, W: P.W, H: P.H, wb: spec.WB, R: P.R, axleRear: P.xr - (P.xr + P.xfw) / 2, axleFront: P.xfw - (P.xr + P.xfw) / 2, seat: new THREE.Vector3(0.38, Math.min(P.rideH - 0.08, P.H - 1.4), sx - (P.xr + P.xfw) / 2 - 0.1), eye: new THREE.Vector3(0.38, Math.min(P.rideH - 0.08, P.H - 1.4) + 1.2, sx - (P.xr + P.xfw) / 2 + 0.05) },
  };
}

// Merge every static accessory mesh per material (one draw call per material instead of dozens) and
// build a low-detail wheel set for distant cars.
function optimizeVehicle(offset, body, lights, wheels, P, spec) {
  const lightMats = new Set(Object.values(lights).filter(m => m && m.isMaterial));
  const groups = new Map();
  for (const ch of [...offset.children]) {
    if (!ch.isMesh || ch === body || Array.isArray(ch.material)) continue;
    ch.updateMatrix();
    let g = ch.geometry.clone(); g.applyMatrix4(ch.matrix); if (g.index) g = g.toNonIndexed();
    const mat = ch.material; const keepUv = !!mat.map;
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && !(k === 'uv' && keepUv)) g.deleteAttribute(k);
    if (keepUv && !g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    let a = groups.get(mat); if (!a) groups.set(mat, a = []); a.push(g); offset.remove(ch);
  }
  const detail = [], lightMeshes = [];
  for (const [mat, geos] of groups) {
    const m = new THREE.Mesh(mergeGeometries(geos), mat); m.receiveShadow = true;
    m.castShadow = mat === body.material; offset.add(m);
    if (lightMats.has(mat)) { lightMeshes.push(m); if (mat !== lights.head && mat !== lights.tail) detail.push(m); } else detail.push(m);
  }
  // low detail: 4 plain cylinders
  const lw = []; for (const w of wheels) { const c = new THREE.CylinderGeometry(P.R, P.R, 0.24, 12).rotateX(Math.PI / 2); c.deleteAttribute('uv'); c.translate(w.steer.position.x, w.steer.position.y, w.steer.position.z); lw.push(c.toNonIndexed()); }
  const low = new THREE.Mesh(mergeGeometries(lw), mats().tire); low.visible = false; offset.add(low);
  for (const w of wheels) w.steer.traverse(o => { if (o.isMesh) o.castShadow = o.geometry === wheelGeos(P.R, 0.24, spec.wheel).tire || o.material === mats().tire; });
  return { detail, low, wheels: wheels.map(w => w.steer), far: false };
}

function crossTex() { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 64); x.fillStyle = '#d00'; x.fillRect(0, 26, 256, 12); x.fillRect(110, 4, 36, 56); x.fillRect(96, 18, 64, 28); x.fillStyle = '#d00'; x.font = 'bold 18px sans-serif'; x.fillText('EMS', 8, 22); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }

// ------------------------------------------------------------------ motorcycles
function buildBike(spec, color) {
  const m = mats(); color = color || spec.colors[0];
  const root = new THREE.Group(); const susp = new THREE.Group(); root.add(susp);
  const lean = new THREE.Group(); susp.add(lean);   // leaning group (bikes lean into turns)
  const paintMat = new THREE.MeshPhysicalMaterial({ color, roughness: .3, metalness: .5, clearcoat: 1, clearcoatRoughness: .05 });
  const R = spec.R, WB = spec.WB, kind = spec.bike;
  const zr = -WB / 2, zf = WB / 2;
  const add = (g, mat, x, y, z, rx = 0, rz = 0) => { const o = new THREE.Mesh(g, mat); o.position.set(x, y, z); o.rotation.x = rx; o.rotation.z = rz; o.castShadow = true; lean.add(o); return o; };
  const wheels = [];
  for (const [z, front] of [[zf, true], [zr, false]]) {
    const style = kind === 'dirt' || kind === 'cruiser' ? 'steel' : 'five';
    const TW = kind === 'sport' ? (front ? 0.12 : 0.19) : kind === 'cruiser' ? 0.16 : 0.1;
    const w = makeWheel(R, TW, kind === 'dirt' || kind === 'cruiser' ? 'multi' : 'five', { noCaliper: false });
    w.steer.rotation.y = Math.PI / 2; w.steer.position.set(0, R, z);
    const holder = new THREE.Group(); holder.add(w.steer); lean.add(holder);
    wheels.push({ steer: holder, spin: w.spin, front, side: 0, baseY: R });
  }
  const tube = (a, b, r, mat) => { const v = new THREE.Vector3().subVectors(b, a); const len = v.length(); const g = new THREE.CylinderGeometry(r, r, len, 8); g.translate(0, len / 2, 0); const o = new THREE.Mesh(g, mat); o.position.copy(a); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()); o.castShadow = true; lean.add(o); return o; };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const frameMat = kind === 'sport' ? m.rimDark : m.chrome;
  // forks + handlebars
  const headY = kind === 'cruiser' ? R + 0.62 : R + 0.62, headZ = zf - (kind === 'cruiser' ? 0.42 : 0.24);
  for (const s of [-1, 1]) tube(V(s * 0.09, R, zf), V(s * 0.09, headY, headZ), 0.025, m.chrome);
  tube(V(-0.36, headY + 0.08, headZ - 0.05), V(0.36, headY + 0.08, headZ - 0.05), 0.016, m.black);
  // frame
  tube(V(0, headY - 0.05, headZ), V(0, R + 0.1, zr + 0.35), 0.045, frameMat);
  tube(V(0, R + 0.25, 0.05), V(0, R, zr), 0.035, frameMat);
  // engine block
  add(new THREE.BoxGeometry(0.32, 0.32, 0.45), m.rimDark, 0, R + 0.12, 0.05);
  if (kind === 'cruiser') for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.09, 0.09, 0.32, 12), m.chrome, s * 0.12, R + 0.32, 0.05, 0, s * 0.5);
  // tank
  const tank = new THREE.SphereGeometry(0.5, 16, 10); tank.scale(0.36, 0.24, kind === 'cruiser' ? 0.62 : 0.56);
  add(tank, paintMat, 0, headY - 0.1, headZ - 0.32);
  // seat + tail
  const seat = new THREE.BoxGeometry(0.26, 0.08, kind === 'cruiser' ? 0.55 : 0.5); add(seat, m.leather, 0, kind === 'cruiser' ? R + 0.4 : headY - 0.07, zr + (kind === 'cruiser' ? 0.55 : 0.35));
  if (kind === 'sport') {
    const tail = new THREE.ConeGeometry(0.14, 0.55, 4); tail.rotateX(-Math.PI / 2); tail.rotateZ(Math.PI / 4); add(tail, paintMat, 0, headY + 0.0, zr + 0.05);
    const fair = new THREE.SphereGeometry(0.5, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.6); fair.scale(0.42, 0.55, 0.62); add(fair, paintMat, 0, R + 0.45, zf - 0.38, -1.25);
    const screen = new THREE.PlaneGeometry(0.3, 0.22); add(screen, m.glassClear, 0, headY + 0.18, headZ + 0.06, -0.6);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.03, 0.32, 0.6), paintMat, s * 0.2, R + 0.3, 0.2);
  }
  if (kind === 'scooter') { const body = new THREE.BoxGeometry(0.4, 0.4, 0.8); add(body, paintMat, 0, R + 0.25, zr + 0.35); const shield = new THREE.BoxGeometry(0.42, 0.75, 0.08); add(shield, paintMat, 0, R + 0.45, zf - 0.33, 0.2); add(new THREE.BoxGeometry(0.38, 0.04, 0.5), m.rubber, 0, R + 0.08, 0.05); }
  if (kind === 'dirt') { const fend = new THREE.BoxGeometry(0.14, 0.02, 0.5); add(fend, paintMat, 0, R * 2 + 0.06, zf + 0.05, 0.2); add(new THREE.BoxGeometry(0.14, 0.02, 0.55), paintMat, 0, headY + 0.02, zr + 0.15, -0.35); add(new THREE.BoxGeometry(0.34, 0.25, 0.04), paintMat, 0, headY - 0.02, zf - 0.18, -0.3); }
  if (kind === 'cruiser') { for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.5, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.24, 0.2, 0.5), paintMat, s * 0.0, R * 2 + 0.02, s > 0 ? zf : zr, 0, 0); }
  // exhaust
  tube(V(0.16, R + 0.05, 0.1), V(0.2, R + (kind === 'sport' ? 0.35 : 0.12), zr - 0.05), 0.04, m.chrome);
  // lights
  const lights = { head: lightMat(0xfff4e0, 0.3), tail: lightMat(0xff1a10, 0.6), indL: lightMat(0xff9a00, 0), indR: lightMat(0xff9a00, 0), rev: lightMat(0xffffff, 0) };
  add(new THREE.SphereGeometry(0.08, 12, 8).scale(1, 0.8, 0.5), lights.head, 0, headY - 0.05, headZ + 0.1);
  add(new THREE.BoxGeometry(0.14, 0.05, 0.04), lights.tail, 0, (kind === 'sport' ? headY : R + 0.5), zr - 0.18);
  const steering = new THREE.Group(); lean.add(steering);
  return { root, susp, lean, body: null, paint: paintMat, lights, wheels, steering, spec, bike: true, P: { L: spec.L, W: spec.W, H: spec.H, R },
    dims: { L: spec.L, W: spec.W, H: spec.H, wb: WB, R, axleRear: zr, axleFront: zf, seat: new THREE.Vector3(0, (kind === 'cruiser' ? R + 0.4 : headY - 0.07) - 0.86, zr + (kind === 'cruiser' ? 0.5 : 0.42)), eye: new THREE.Vector3(0, headY + 0.45, -0.1) } };
}

// ------------------------------------------------------------------ boats
function buildBoat(spec, color) {
  const m = mats(); color = color || spec.colors[0];
  const root = new THREE.Group(); const susp = new THREE.Group(); root.add(susp);
  const hullMat = new THREE.MeshPhysicalMaterial({ color, roughness: .25, metalness: .1, clearcoat: 1, clearcoatRoughness: .05 });
  const L = spec.L, W = spec.W;
  // V-hull loft along z
  const S = 24, RN = 9; const pos = [], idx = [];
  for (let i = 0; i <= S; i++) {
    const u = i / S, z = -L / 2 + u * L;
    const w = W / 2 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.5 + u * 0.55)), 0.6) * (u < 0.05 ? 0.92 : 1);
    const deck = 0.55 + u * 0.25, keel = -0.45 + u * u * 0.35;
    for (let k = 0; k < RN; k++) { const a = k / (RN - 1); const zz = (a - 0.5) * 2; const y = keel + (deck - keel) * Math.pow(Math.abs(zz), 1.4); pos.push(zz * w, a === 0 || a === 1 ? deck : y, z); }
  }
  for (let i = 0; i < S; i++) for (let k = 0; k < RN - 1; k++) { const a = i * RN + k, b = a + 1, c = a + RN, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  hullMat.side = THREE.DoubleSide;
  const hull = new THREE.Mesh(g, hullMat); hull.castShadow = true; susp.add(hull);
  const deckMat = new THREE.MeshStandardMaterial({ color: 0xc9a878, roughness: .6 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 0.06, L * 0.88), spec.boat === 'jetski' ? m.black : deckMat); deck.position.y = 0.58; susp.add(deck);
  if (spec.boat === 'speed') {
    const ws = new THREE.Mesh(new THREE.BoxGeometry(W * 0.85, 0.45, 0.05), m.glassClear); ws.position.set(0, 0.85, 0.6); ws.rotation.x = -0.5; susp.add(ws);
    for (const s of [-1, 1]) { const seat = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.6), m.leather); seat.position.set(s * 0.5, 0.8, -0.3); susp.add(seat); }
    const bench = new THREE.Mesh(new THREE.BoxGeometry(W * 0.8, 0.4, 0.7), m.leather); bench.position.set(0, 0.8, -2.2); susp.add(bench);
    const eng = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.5), m.black); eng.position.set(0, 0.5, -L / 2 - 0.1); susp.add(eng);
  } else {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 1.1), m.leather); seat.position.set(0, 0.75, -0.3); susp.add(seat);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.05), m.black); bar.position.set(0, 1.0, 0.55); susp.add(bar);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, 0.3, 0.8), hullMat); nose.position.set(0, 0.7, 0.9); susp.add(nose);
  }
  const lights = { head: lightMat(0xfff4e0, 0.2), tail: lightMat(0xff1a10, 0.4), indL: lightMat(0xff9a00, 0), indR: lightMat(0xff9a00, 0), rev: lightMat(0xffffff, 0) };
  return { root, susp, body: hull, paint: hullMat, lights, wheels: [], steering: new THREE.Group(), spec, boat: true, P: { L, W, H: spec.H, R: 0 },
    dims: { L, W, H: spec.H, wb: L * 0.6, R: 0, axleRear: -L * 0.3, axleFront: L * 0.3, seat: new THREE.Vector3(0.5, 0.9, -0.3), eye: new THREE.Vector3(0.5, 1.6, -0.2) } };
}
