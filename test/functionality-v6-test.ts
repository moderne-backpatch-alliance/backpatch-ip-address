import chai from 'chai';
import { Address4 } from '../src/ipv4';
import { Address6 } from '../src/ipv6';
import { AddressError } from '../src/address-error';
import { BigInteger } from 'jsbn';
import { sprintf } from 'sprintf-js';
import { v6 } from '../src/ip-address';

const { expect } = chai;
const should = chai.should();

// A convenience function to convert a list of IPv6 address notations
// to Address6 instances
function notationsToAddresseses(notations: string[]): Address6[] {
  return notations.map((notation) => new Address6(notation));
}

describe('v6', () => {
  describe('An invalid address', () => {
    it('is invalid', () => {
      should.Throw(() => new Address6('a:abcde::'));
      should.equal(Address6.isValid('a:abcde::'), false);
    });
  });

  describe('input length', () => {
    // Six four-digit groups, six colons, and a dotted quad: the longest
    // well-formed address is 45 characters, and CPython's ipaddress module
    // draws the same line. Anything longer is rejected before the parser
    // builds a diagnostic, since the bad-character diagnostic wraps every
    // offending character in a span and an unbounded input made that
    // allocation unbounded too.
    const longest = 'ffff:ffff:ffff:ffff:ffff:ffff:255.255.255.255';

    it('accepts the longest well-formed address, with a suffix and a zone', () => {
      longest.length.should.equal(45);

      should.equal(Address6.isValid(longest), true);
      should.equal(Address6.isValid(`${longest}/128`), true);
      should.equal(Address6.isValid(`${longest}%eth0`), true);
      should.equal(Address6.isValid(`${longest}/128%eth0`), true);
      should.equal(Address6.isValid(`2001:db8::1%${'x'.repeat(100)}`), true);
    });

    it('takes a zone from the first % and rejects a line terminator in it', () => {
      new Address6('fe80::1%a%b').zone.should.equal('%a%b');
      new Address6('fe80::1%').zone.should.equal('%');

      for (const terminator of [
        '\n',
        '\r',
        String.fromCharCode(0x2028),
        String.fromCharCode(0x2029),
      ]) {
        should.equal(Address6.isValid(`fe80::1%eth0${terminator}`), false);
        should.equal(Address6.isValid(`fe80::1%a${terminator}b%c`), false);
      }
    });

    it('rejects a longer address without building a diagnostic', () => {
      const inputs = [
        'f'.repeat(46),
        `${'f'.repeat(46)}/64`,
        '!'.repeat(1 << 20),
        // A line terminator keeps a `%` from starting a zone, so every one of
        // these is a candidate zone start that fails.
        `${'%'.repeat(1 << 17)}\n`,
      ];

      for (const input of inputs) {
        should.equal(Address6.isValid(input), false);
        should.Throw(() => new Address6(input), AddressError, /at most 45 characters/);

        try {
          // eslint-disable-next-line no-new
          new Address6(input);
        } catch (e) {
          should.equal((e as AddressError).parseMessage, undefined);
          (e as AddressError).message.length.should.be.below(100);
        }
      }
    });
  });

  describe('a fully ellided /0 address', () => {
    const topic = new Address6('::/0');

    it('gets the correct reverse from', () => {
      topic.reverseForm({ omitSuffix: true }).should.equal('');
      topic.reverseForm().should.equal('ip6.arpa.');
    });
  });

  describe('A link local address', () => {
    const topic = new Address6('fe80::baf6:b1ff:fe15:4885');

    it('gets the correct type', () => {
      topic.getType().should.equal('Link-local unicast');

      topic.isTeredo().should.equal(false);
      topic.isLoopback().should.equal(false);
      topic.isMulticast().should.equal(false);
      topic.isLinkLocal().should.equal(true);
    });

    // RFC 4291 §2.4 assigns the whole of fe80::/10 to link-local unicast, not
    // only the fe80::/64 that stateless autoconfiguration happens to land in.
    it('covers all of fe80::/10, not only fe80::/64', () => {
      notationsToAddresseses([
        'fe81::1',
        'fe8f::1',
        'fe90::1',
        'fea0::1',
        'febf::1',
        'febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
        'fe80:0:0:1::1',
        'fe80::1:0:0:0:1',
      ]).forEach((topic) => {
        should.equal(topic.isLinkLocal(), true, topic.address);
      });
    });

    it('rejects the neighbors of fe80::/10', () => {
      notationsToAddresseses(['fe7f::1', 'fec0::1', 'fc00::1', 'ff02::1']).forEach((topic) => {
        should.equal(topic.isLinkLocal(), false, topic.address);
      });
    });
  });

  describe('A correct address', () => {
    const topic = new Address6('a:b:c:d:e:f:0:1/64');

    it('contains no uppercase letters', () => {
      /[A-Z]/.test(topic.address).should.equal(false);
    });

    it('validates as correct', () => {
      topic.isCorrect().should.equal(true);

      should.equal(topic.correctForm(), 'a:b:c:d:e:f:0:1');
      should.equal(Address6.isValid('a:b:c:d:e:f:0:1'), true);
    });

    it('converts to and from a signed byte array', () => {
      const bytes = topic.toByteArray();
      const address = Address6.fromByteArray(bytes);

      address.correctForm().should.equal(topic.correctForm());
    });

    it('converts to and from an unsigned byte array', () => {
      const unsignedBytes = topic.toUnsignedByteArray();
      const address = Address6.fromUnsignedByteArray(unsignedBytes);

      address.correctForm().should.equal(topic.correctForm());
    });

    it('gets the correct type', () => {
      topic.getType().should.equal('Global unicast');

      topic.isTeredo().should.equal(false);
      topic.isLoopback().should.equal(false);
      topic.isMulticast().should.equal(false);
      topic.isLinkLocal().should.equal(false);
    });

    it('gets the correct reverse from', () => {
      topic.reverseForm({ omitSuffix: true }).should.equal('d.0.0.0.c.0.0.0.b.0.0.0.a.0.0.0');

      topic.reverseForm().should.equal('d.0.0.0.c.0.0.0.b.0.0.0.a.0.0.0.ip6.arpa.');
    });

    it('gets the correct scope', () => {
      topic.getScope().should.equal('Global');
    });

    it('gets the correct is6to4 information', () => {
      topic.is6to4().should.equal(false);
    });

    it('gets the correct microsoft transcription', () => {
      topic.microsoftTranscription().should.equal('a-b-c-d-e-f-0-1.ipv6-literal.net');
    });

    it('has correct bit information', () => {
      topic
        .getBitsPastSubnet()
        .should.equal('0000000000001110000000000000111100000000000000000000000000000001');

      topic.getBitsBase16(0, 64).should.equal('000a000b000c000d');

      topic.getBitsBase16(0, 128).should.equal('000a000b000c000d000e000f00000001');

      should.Throw(() => topic.getBitsBase16(0, 127));

      topic
        .binaryZeroPad()
        .should.equal(
          '0000000000001010000000000000101100000000000011000000000000001101' +
            '0000000000001110000000000000111100000000000000000000000000000001'
        );
    });
  });

  describe('An address with a subnet', () => {
    const topic = new Address6('ffff::/64');

    it('is contained by an identical address with an identical subnet', () => {
      const same = new Address6('ffff::/64');

      topic.isInSubnet(same).should.equal(true);
    });

    it('has a correct start address', () => {
      should.equal(topic.startAddress().correctForm(), 'ffff::');
    });

    it('has a correct start address hosts only', () => {
      should.equal(topic.startAddressExclusive().correctForm(), 'ffff::1');
    });

    it('has a correct end address', () => {
      should.equal(topic.endAddress().correctForm(), 'ffff::ffff:ffff:ffff:ffff');
    });

    it('has a correct end address hosts only', () => {
      should.equal(topic.endAddressExclusive().correctForm(), 'ffff::ffff:ffff:ffff:fffe');
    });

    it('calculates and formats the subnet size', () => {
      topic.possibleSubnets().should.equal('18,446,744,073,709,551,616');
      topic.possibleSubnets(128).should.equal('18,446,744,073,709,551,616');
      topic.possibleSubnets(96).should.equal('4,294,967,296');
      topic.possibleSubnets(65).should.equal('2');
      topic.possibleSubnets(64).should.equal('1');
      topic.possibleSubnets(63).should.equal('0');
      topic.possibleSubnets(0).should.equal('0');
    });
  });

  describe('Small subnets', () => {
    const topic = new Address6('ffff::/64');

    it('is contained by larger subnets', () => {
      for (let i = 63; i > 0; i--) {
        const larger = new Address6(sprintf('ffff::/%d', i));

        topic.isInSubnet(larger).should.equal(true);
      }
    });
  });

  describe('Large subnets', () => {
    const topic = new Address6('ffff::/8');

    it('is not contained by smaller subnets', () => {
      for (let i = 9; i <= 128; i++) {
        const smaller = new Address6(sprintf('ffff::/%d', i));

        topic.isInSubnet(smaller).should.equal(false);
      }
    });
  });

  describe('A canonical address', () => {
    const topic = new Address6('000a:0000:0000:0000:0000:0000:0000:000b');

    it('is 39 characters long', () => {
      should.equal(topic.address.length, 39);
    });

    it('validates as canonical', () => {
      topic.isCanonical().should.equal(true);

      should.equal(topic.canonicalForm(), '000a:0000:0000:0000:0000:0000:0000:000b');
    });
  });

  describe('A v4-in-v6 address', () => {
    const topic = new Address6('::192.168.0.1');

    it('is v4', () => {
      topic.is4().should.equal(true);
    });
  });

  describe('An address with a subnet', () => {
    const topic = new Address6('a:b::/48');

    it('parses the subnet', () => {
      should.equal(topic.subnet, '/48');
    });

    it('is in its own subnet', () => {
      topic.isInSubnet(new Address6('a:b::/48')).should.equal(true);
    });

    it('is not in another subnet', () => {
      topic.isInSubnet(new Address6('a:c::/48')).should.equal(false);
    });
  });

  describe('An address with a zone', () => {
    const topic = new Address6('a::b%abcdefg');

    it('parses the zone', () => {
      should.equal(topic.zone, '%abcdefg');
    });
  });

  describe('group() with a zone containing HTML characters', () => {
    const payload = 'fe80::1%<b>';
    const topic = new Address6(payload);

    it('stores the raw zone on the instance', () => {
      should.equal(topic.zone, '%<b>');
    });

    it('does not include the zone in the grouped HTML output', () => {
      const html = topic.group();
      html.should.not.include('<b>');
    });

    it('does not include the zone in the non-elided grouped HTML output', () => {
      const nonElided = new Address6('a:b:c:d:1:2:3:4%<b>');
      const html = nonElided.group();
      html.should.not.include('<b>');
    });
  });

  describe('link() with options containing HTML characters', () => {
    const topic = new Address6('2001:db8::1');

    it('escapes the className', () => {
      const html = topic.link({ className: 'a"b' });
      html.should.include('class="a&quot;b"');
    });

    it('escapes the prefix', () => {
      const html = topic.link({ prefix: 'a"b' });
      html.should.include('href="a&quot;b');
    });
  });

  describe('parse4in6 leading-zero error', () => {
    it('highlights the offending IPv4 octet in parseMessage', () => {
      try {
        // eslint-disable-next-line no-new
        new Address6('::ffff:10.0.01.1');
        throw new Error('expected Address6 constructor to throw');
      } catch (e) {
        (e as any).parseMessage.should.include('<span class="parse-error">0</span>');
        (e as any).parseMessage.should.include('::ffff:');
      }
    });

    it('escapes HTML characters in the prefix', () => {
      try {
        // eslint-disable-next-line no-new
        new Address6('<b>:10.0.01.1');
        throw new Error('expected Address6 constructor to throw');
      } catch (e) {
        const parseMessage = (e as any).parseMessage;
        parseMessage.should.not.include('<b>');
        parseMessage.should.include('&lt;b&gt;');
      }
    });
  });

  describe('A teredo address', () => {
    const topic = new Address6('2001:0000:ce49:7601:e866:efff:62c3:fffe');

    it('validates as Teredo', () => {
      topic.isTeredo().should.equal(true);
    });

    it('contains valid Teredo information', () => {
      const teredo = topic.inspectTeredo();

      should.equal(teredo.prefix, '2001:0000');
      should.equal(teredo.server4, '206.73.118.1');
      should.equal(teredo.flags, '1110100001100110');
      should.equal(teredo.udpPort, '4096');
      should.equal(teredo.client4, '157.60.0.1');
    });
  });

  describe('A 6to4 address', () => {
    const topic = new Address6('2002:ce49:7601:1:2de:adff:febe:eeef');

    it('validates as 6to4', () => {
      topic.is6to4().should.equal(true);
    });

    it('contains valid 6to4 information', () => {
      const sixToFourProperties = topic.inspect6to4();

      should.equal(sixToFourProperties.prefix, '2002');
      should.equal(sixToFourProperties.gateway, '206.73.118.1');
    });
  });

  describe('A different notation of the same address', () => {
    const addresses = notationsToAddresseses([
      '2001:db8:0:0:1:0:0:1/128',
      '2001:db8:0:0:1:0:0:1/128%eth0',
      '2001:db8:0:0:1:0:0:1%eth0',
      '2001:db8:0:0:1:0:0:1',
      '2001:0db8:0:0:1:0:0:1',
      '2001:db8::1:0:0:1',
      '2001:db8::0:1:0:0:1',
      '2001:0db8::1:0:0:1',
      '2001:db8:0:0:1::1',
      '2001:db8:0000:0:1::1',
      '2001:DB8:0:0:1::1',
    ]);

    it('is parsed to the same result', () => {
      addresses.forEach((topic) => {
        should.equal(topic.correctForm(), '2001:db8::1:0:0:1');
        should.equal(topic.canonicalForm(), '2001:0db8:0000:0000:0001:0000:0000:0001');
        should.equal(topic.to4in6(), '2001:db8::1:0:0.0.0.1');
        should.equal(topic.decimal(), '08193:03512:00000:00000:00001:00000:00000:00001');
        should.equal(
          topic.binaryZeroPad(),
          '0010000000000001000011011011100000000000000000000000000000000000' +
            '0000000000000001000000000000000000000000000000000000000000000001'
        );
      });
    });
  });

  describe('to4in6', () => {
    it('should produce a valid 4in6 address', () => {
      const topic1 = new Address6('1:2:3:4:5:6:7:8');
      const topic2 = new Address6('1:2:3:4::7:8');

      topic1.to4in6().should.equal('1:2:3:4:5:6:0.7.0.8');
      topic2.to4in6().should.equal('1:2:3:4::0.7.0.8');
    });
  });

  describe('Address from an IPv4 address', () => {
    const obj = Address6.fromAddress4('192.168.0.1/30');

    it('should parse correctly', () => {
      expect(obj.correctForm()).to.equal('::ffff:c0a8:1');
      expect(obj.to4in6()).to.equal('::ffff:192.168.0.1');
      expect(obj.subnetMask).to.equal(126);
    });

    it('should generate a 6to4 address', () => {
      expect(obj.to6to4()?.correctForm()).to.equal('2002:c0a8:1::');
    });

    it('should generate a v4 address', () => {
      expect(obj.to4().correctForm()).to.equal('192.168.0.1');
    });
  });

  describe('Address given in ap6.arpa form', () => {
    const obj = Address6.fromArpa(
      'e.f.f.f.3.c.2.6.f.f.f.e.6.6.8.e.1.0.6.7.9.4.e.c.0.0.0.0.1.0.0.2.ip6.arpa.'
    );

    it('should return an Address6 object', () => {
      expect(obj instanceof Address6).to.equal(true);
    });

    it('should generate a valid v6 address', () => {
      expect(obj.correctForm()).to.equal('2001:0:ce49:7601:e866:efff:62c3:fffe');
    });

    it('should fail with an invalid ip6.arpa length', () => {
      should.Throw(() =>
        Address6.fromArpa('e.f.f.f.3.c.2.6.f.f.f.e.6.6.8.0.6.7.9.4.e.c.0.0.0.0.1.0.0.2.ip6.arpa.')
      );
    });
  });

  describe('Address inside a URL or inside a URL with a port', () => {
    it('should work with a host address', () => {
      const obj = Address6.fromURL('2001:db8::5');

      expect(obj.address?.address).to.equal('2001:db8::5');
      expect(obj.port).to.equal(null);
    });

    it('should fail with an invalid URL', () => {
      const obj = Address6.fromURL('http://zombo/foo');

      expect(obj.error).to.equal('failed to parse address from URL');
      expect(obj.address).to.equal(null);
      expect(obj.port).to.equal(null);
    });

    it('should work with a basic URL', () => {
      const obj = Address6.fromURL('http://2001:db8::5/foo');

      expect(obj.address?.address).equal('2001:db8::5');
      expect(obj.port).to.equal(null);
    });

    it('should work with a basic URL enclosed in brackets', () => {
      const obj = Address6.fromURL('http://[2001:db8::5]/foo');

      expect(obj.address?.address).equal('2001:db8::5');
      expect(obj.port).to.equal(null);
    });

    it('should work with a URL with a port', () => {
      const obj = Address6.fromURL('http://[2001:db8::5]:80/foo');

      expect(obj.address?.address).to.equal('2001:db8::5');
      expect(obj.port).to.equal(80);
    });

    it('should work with a URL with a long port number', () => {
      const obj = Address6.fromURL('http://[2001:db8::5]:65536/foo');

      expect(obj.address?.address).to.equal('2001:db8::5');
      expect(obj.port).to.equal(65536);
    });

    it('should work with a address with a port', () => {
      const obj = Address6.fromURL('[2001:db8::5]:80');

      expect(obj.address?.address).to.equal('2001:db8::5');
      expect(obj.port).to.equal(80);
    });

    it('should work with an address with a long port', () => {
      const obj = Address6.fromURL('[2001:db8::5]:65536');

      expect(obj.address?.address).to.equal('2001:db8::5');
      expect(obj.port).to.equal(65536);
    });

    it('should parse the address but fail with an invalid port', () => {
      const obj = Address6.fromURL('[2001:db8::5]:65537');

      expect(obj.address?.address).to.equal('2001:db8::5');
      expect(obj.port).to.equal(null);
    });

    it('should fail with an invalid address and not return a port', () => {
      const obj = Address6.fromURL('[2001:db8:z:5]:65536');

      expect(obj.error).to.equal('failed to parse address with port');
      expect(obj.port).to.equal(null);
    });
  });

  describe('An address from a BigInteger', () => {
    const topic = Address6.fromBigInteger(new BigInteger('51923840109643282840007714694758401'));

    it('should parse correctly', () => {
      should.equal(topic.correctForm(), 'a:b:c:d:e:f:0:1');
    });
  });

  describe('HTML helpers', () => {
    describe('href', () => {
      const topic = new Address6('2001:4860:4001:803::1011');

      it('should generate a URL correctly', () => {
        topic.href().should.equal('http://[2001:4860:4001:803::1011]/');
        topic.href(8080).should.equal('http://[2001:4860:4001:803::1011]:8080/');
      });
    });

    describe('link', () => {
      const topic = new Address6('2001:4860:4001:803::1011');

      it('should generate an anchor correctly', () => {
        topic
          .link()
          .should.equal(
            '<a href="/#address=2001:4860:4001:803::1011">2001:4860:4001:803::1011</a>'
          );

        topic
          .link({ className: 'highlight', prefix: '/?address=' })
          .should.equal(
            '<a href="/?address=2001:4860:4001:803::1011" ' +
              'class="highlight">2001:4860:4001:803::1011</a>'
          );
      });

      it('should generate a v4inv6 anchor correctly', () => {
        const topic4 = new Address6('::ffff:c0a8:1');

        topic4
          .link({ v4: true })
          .should.equal('<a href="/#address=::ffff:192.168.0.1">::ffff:192.168.0.1</a>');
      });
    });

    describe('group', () => {
      it('should group a fully ellided address', () => {
        const topic = new Address6('::');

        topic
          .group()
          .should.equal(
            ':<span class="hover-group group-0 group-1 group-2 ' +
              'group-3 group-4 group-5 group-6 group-7"></span>:'
          );
      });

      it('should group an address with no ellision', () => {
        const topic = new Address6('a:b:c:d:1:2:3:4');

        topic
          .group()
          .should.equal(
            '<span class="hover-group group-0">a</span>:' +
              '<span class="hover-group group-1">b</span>:' +
              '<span class="hover-group group-2">c</span>:' +
              '<span class="hover-group group-3">d</span>:' +
              '<span class="hover-group group-4">1</span>:' +
              '<span class="hover-group group-5">2</span>:' +
              '<span class="hover-group group-6">3</span>:' +
              '<span class="hover-group group-7">4</span>'
          );
      });

      it('should group an ellided address', () => {
        const topic = new Address6('2001:4860:4001:803::1011');

        topic
          .group()
          .should.equal(
            '<span class="hover-group group-0">2001</span>:' +
              '<span class="hover-group group-1">4860</span>:' +
              '<span class="hover-group group-2">4001</span>:' +
              '<span class="hover-group group-3">803</span>:' +
              '<span class="hover-group group-4 group-5 ' +
              'group-6"></span>:' +
              '<span class="hover-group group-7">1011</span>'
          );
      });

      it('should group an IPv4 address', () => {
        const topic = new Address6('::ffff:192.168.0.1');

        topic.is4().should.equal(true);

        topic
          .group()
          .should.equal(
            ':<span class="hover-group group-0 group-1 group-2 group-3 group-4"></span>' +
              ':<span class="hover-group group-5">ffff</span>:' +
              '<span class="hover-group group-v4 group-6">192.168</span>.<span class="hover-group group-v4 group-7">0.1</span>'
          );
      });
    });
  });

  describe('String helpers', () => {
    describe('spanLeadingZeroes', () => {
      it('should span leading zeroes', () => {
        const topic = v6.helpers.spanLeadingZeroes('0000:0000:4444:0001');

        topic.should.equal(
          '<span class="zero">0000</span>:' +
            '<span class="zero">0000</span>:4444:' +
            '<span class="zero">000</span>1'
        );
      });

      it('should HTML-escape non-pass-through segments', () => {
        const topic = v6.helpers.simpleGroup('<b>bold</b>');

        topic[0].should.equal(
          '<span class="hover-group group-0">&lt;b&gt;bold&lt;/b&gt;</span>',
        );
      });
    });

    describe('spanAll', () => {
      it('should HTML-escape characters in the class attribute', () => {
        const topic = v6.helpers.spanAll('"');

        topic.should.equal(
          '<span class="digit value-&quot; position-0">&quot;</span>',
        );
      });

      it('should span leading zeroes', () => {
        const topic = v6.helpers.spanAll('001100');

        topic.should.equal(
          '<span class="digit value-0 position-0">' +
            '<span class="zero">0</span></span>' +
            '<span class="digit value-0 position-1">' +
            '<span class="zero">0</span></span>' +
            '<span class="digit value-1 position-2">1</span>' +
            '<span class="digit value-1 position-3">1</span>' +
            '<span class="digit value-0 position-4">' +
            '<span class="zero">0</span></span>' +
            '<span class="digit value-0 position-5">' +
            '<span class="zero">0</span></span>'
        );
      });

      it('should span leading zeroes with offset', () => {
        const topic = v6.helpers.spanAll('001100', 1);

        topic.should.equal(
          '<span class="digit value-0 position-1">' +
            '<span class="zero">0</span></span>' +
            '<span class="digit value-0 position-2">' +
            '<span class="zero">0</span></span>' +
            '<span class="digit value-1 position-3">1</span>' +
            '<span class="digit value-1 position-4">1</span>' +
            '<span class="digit value-0 position-5">' +
            '<span class="zero">0</span></span>' +
            '<span class="digit value-0 position-6">' +
            '<span class="zero">0</span></span>'
        );
      });
    });
  });

  describe('containment across address families', () => {
    // mask() is a bit string of the family's width, and the leading bits of
    // a 32-bit string can coincide with those of a 128-bit one: a00::1 and
    // 10.0.0.0/8 both mask to 00001010. An address of one family is never
    // inside a network of the other.
    const pairs: Array<[Address4 | Address6, Address4 | Address6]> = [
      [new Address6('a00::1'), new Address4('10.0.0.0/8')],
      [new Address4('10.0.0.1'), new Address6('a00::/8')],
      [new Address4('32.0.0.1'), new Address6('2000::/3')],
      [new Address6('::ffff:10.0.0.1'), new Address4('10.0.0.0/8')],
      [new Address4('10.0.0.1'), new Address6('::ffff:10.0.0.0/104')],
      [new Address4('0.0.0.0/0'), new Address6('::/0')],
      [new Address6('::/0'), new Address4('0.0.0.0/0')],
    ];

    it('isInSubnet is false for an address of the other family', () => {
      for (const [address, network] of pairs) {
        should.equal(
          address.isInSubnet(network),
          false,
          `${address.address} in ${network.address}`,
        );
      }
    });

    it('still reports containment once the address is converted', () => {
      should.equal(
        new Address6('::ffff:10.0.0.1').to4().isInSubnet(new Address4('10.0.0.0/8')),
        true,
      );
      should.equal(
        Address6.fromAddress4('10.0.0.1').isInSubnet(new Address6('::ffff:10.0.0.0/104')),
        true,
      );
    });
  });

  describe('an address with more than one subnet suffix', () => {
    // RE_SUBNET_STRING anchors on the end of the address, so it strips only
    // the trailing suffix. Anything left over is malformed and must be
    // rejected rather than parsed as an address group, which produced a NaN
    // group and a correctForm() of '::NaN'. Address4 already rejects the
    // equivalent '10.0.0.1/8/16'.
    const malformed = ['::/0/1', '::1/64/8', 'fe80::/10/64', '2001:db8::1/32/16'];

    it('is rejected by isValid', () => {
      malformed.forEach((notation) => {
        should.equal(Address6.isValid(notation), false, notation);
      });
    });

    it('throws from the constructor', () => {
      malformed.forEach((notation) => {
        should.Throw(() => new Address6(notation), AddressError, undefined, notation);
      });
    });

    it('never leaves NaN in a parsed group', () => {
      malformed.forEach((notation) => {
        try {
          const address = new Address6(notation);
          address.parsedAddress.forEach((group) => {
            should.equal(group.includes('NaN'), false, `${notation} -> ${group}`);
          });
          should.equal(address.correctForm().includes('NaN'), false, notation);
        } catch {
          // Throwing is the expected outcome.
        }
      });
    });

    it('still accepts a single suffix', () => {
      should.equal(new Address6('::/0').subnetMask, 0);
      should.equal(new Address6('::1/128').subnetMask, 128);
      should.equal(new Address6('fe80::/10').subnetMask, 10);
      should.equal(new Address6('fe80::1%eth0/64').subnetMask, 64);
    });
  });
});
