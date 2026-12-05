const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Computes Haversine surface distance in metres between two GPS coordinates.
 */
export function haversineDistance(lat1, lng1, lat2, lng2) {
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return null;
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLng = (lng2 - lng1) * DEG_TO_RAD;
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const a = sinLat * sinLat + Math.cos(phi1) * Math.cos(phi2) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/**
 * Formats distance in metres into crowd-readable telemetry (`42 m` or `1.2 km`).
 */
export function formatDistance(metres) {
  if (!Number.isFinite(metres)) return '--';
  if (metres < 5) return '< 5 m';
  if (metres < 1000) return `${Math.round(metres)} m`;
  return `${(metres / 1000).toFixed(1)} km`;
}

/**
 * Calculates initial true bearing in degrees [0, 360) from point 1 to point 2.
 */
export function calculateBearing(lat1, lng1, lat2, lng2) {
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return null;
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dLng = (lng2 - lng1) * DEG_TO_RAD;

  const y = Math.sin(dLng) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

/**
 * Returns arrow angle relative to phone top edge [0, 360).
 */
export function relativeArrowAngle(targetBearing, deviceHeading = 0) {
  if (!Number.isFinite(targetBearing)) return 0;
  const heading = Number.isFinite(deviceHeading) ? deviceHeading : 0;
  return ((targetBearing - heading) % 360 + 360) % 360;
}

/**
 * Unwraps target angle relative to current continuous angle so CSS rotations
 * never spin backwards across the 0/360 degree boundary.
 */
export function unwrapAngle(currentAngle, nextAngleMod360) {
  const delta = ((((nextAngleMod360 - currentAngle) % 360) + 540) % 360) - 180;
  return currentAngle + delta;
}

/**
 * Maps a bearing in degrees to an 8-point cardinal label.
 */
export function cardinalDirection(deg) {
  if (!Number.isFinite(deg)) return '--';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function getScreenOrientationAngle() {
  if (window.screen?.orientation && Number.isFinite(window.screen.orientation.angle)) {
    return window.screen.orientation.angle;
  }
  if (typeof window.orientation === 'number') {
    return window.orientation;
  }
  return 0;
}

/**
 * Cross-platform compass controller supporting iOS webkitCompassHeading +
 * DeviceOrientationEvent.requestPermission() and Android deviceorientationabsolute.
 */
export class CompassController {
  constructor(onHeading, onStateChange) {
    this.onHeading = onHeading;
    this.onStateChange = onStateChange;
    this.active = false;
    this.smoothedHeading = null;
    this._eventName = null;
    this._fallbackTimer = null;
    this._receivedReading = false;
    this._handleOrientation = this._handleOrientation.bind(this);
  }

  static requiresPermission() {
    return (
      typeof window.DeviceOrientationEvent !== 'undefined' &&
      typeof window.DeviceOrientationEvent.requestPermission === 'function'
    );
  }

  /**
   * Requests compass access (must run inside a user click handler on iOS Safari)
   * and attaches the appropriate orientation listener.
   */
  async start() {
    if (this.active) return 'active';

    if (typeof window.DeviceOrientationEvent === 'undefined') {
      this.onStateChange?.('unavailable');
      return 'unavailable';
    }

    if (CompassController.requiresPermission()) {
      try {
        const result = await window.DeviceOrientationEvent.requestPermission();
        if (result !== 'granted') {
          this.onStateChange?.('denied');
          return 'denied';
        }
      } catch {
        this.onStateChange?.('denied');
        return 'denied';
      }
    }

    this._receivedReading = false;
    this.smoothedHeading = null;

    if ('ondeviceorientationabsolute' in window) {
      this._eventName = 'deviceorientationabsolute';
      window.addEventListener('deviceorientationabsolute', this._handleOrientation, true);
    } else {
      this._eventName = 'deviceorientation';
      window.addEventListener('deviceorientation', this._handleOrientation, true);
    }

    this.active = true;
    this.onStateChange?.('listening');

    clearTimeout(this._fallbackTimer);
    this._fallbackTimer = setTimeout(() => {
      if (this.active && !this._receivedReading) {
        this.onStateChange?.('unavailable');
      }
    }, 1800);

    return 'listening';
  }

  stop() {
    clearTimeout(this._fallbackTimer);
    if (this._eventName) {
      window.removeEventListener(this._eventName, this._handleOrientation, true);
    }
    this._eventName = null;
    this.active = false;
  }

  _handleOrientation(event) {
    let rawHeading = null;

    // iOS Safari provides magnetic north heading directly
    if (typeof event.webkitCompassHeading === 'number' && Number.isFinite(event.webkitCompassHeading)) {
      rawHeading = event.webkitCompassHeading;
    } else if (typeof event.alpha === 'number' && Number.isFinite(event.alpha)) {
      // Android absolute alpha runs counter-clockwise from North
      const isAbsolute = event.absolute === true || this._eventName === 'deviceorientationabsolute';
      if (!isAbsolute && this._eventName !== 'deviceorientation') return;
      const screenAngle = getScreenOrientationAngle();
      rawHeading = (360 - event.alpha + screenAngle) % 360;
    }

    if (rawHeading === null) return;

    const normalized = ((rawHeading % 360) + 360) % 360;
    if (!this._receivedReading) {
      this._receivedReading = true;
      clearTimeout(this._fallbackTimer);
      this.onStateChange?.('active');
    }

    // Smooth across 0/360 boundary via shortest circular arc
    if (this.smoothedHeading === null) {
      this.smoothedHeading = normalized;
    } else {
      const delta = ((((normalized - this.smoothedHeading) % 360) + 540) % 360) - 180;
      this.smoothedHeading = ((this.smoothedHeading + delta * 0.28) % 360 + 360) % 360;
    }

    this.onHeading?.(this.smoothedHeading);
  }
}
