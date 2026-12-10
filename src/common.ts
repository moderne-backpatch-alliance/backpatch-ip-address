import { Address4 } from './ipv4';
import { Address6 } from './ipv6';

export interface ReverseFormOptions {
  omitSuffix?: boolean;
}

/**
 * An address of one family is never inside a network of the other, so an
 * `Address4` against an `Address6` (or the reverse) is `false`. To compare
 * across families, convert first: `Address6.fromAddress4()` or `to4()`.
 */
export function isInSubnet(this: Address4 | Address6, address: Address4 | Address6) {
  // mask() is a bit string of the family's width, and the leading bits of a
  // 32-bit string can coincide with those of a 128-bit one (a00::1 and
  // 10.0.0.0/8 both mask to 00001010), so the widths must agree before the
  // strings are compared.
  if (this.binaryZeroPad().length !== address.binaryZeroPad().length) {
    return false;
  }

  if (this.subnetMask < address.subnetMask) {
    return false;
  }

  if (this.mask(address.subnetMask) === address.mask()) {
    return true;
  }

  return false;
}

export function isCorrect(defaultBits: number) {
  return function (this: Address4 | Address6) {
    if (this.addressMinusSuffix !== this.correctForm()) {
      return false;
    }

    if (this.subnetMask === defaultBits && !this.parsedSubnet) {
      return true;
    }

    return this.parsedSubnet === String(this.subnetMask);
  };
}
