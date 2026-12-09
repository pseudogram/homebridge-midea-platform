import assert from 'node:assert/strict';
import test from 'node:test';
import * as hap from '@homebridge/hap-nodejs';
import AirConditionerAccessory from '../src/accessory/AirConditionerAccessory.ts';
import { DeviceType, ProtocolVersion } from '../src/core/MideaConstants.ts';
import MideaACDevice from '../src/devices/ac/MideaACDevice.ts';
import { ACMode, defaultConfig, defaultDeviceConfig } from '../src/platformUtils.ts';

const logger = {
  debug() {},
  error() {},
  info() {},
  warn() {},
};

const platform = {
  Service: hap.Service,
  Characteristic: hap.Characteristic,
  api: { hap },
  log: logger,
};
const { Active, TargetHeaterCoolerState } = hap.Characteristic;

function createAccessory(attributes) {
  const device = new MideaACDevice(
    logger,
    {
      ip: '127.0.0.1',
      port: 6444,
      id: 1,
      model: 'test',
      sn: 'test',
      name: 'Test AC',
      type: DeviceType.AIR_CONDITIONER,
      version: ProtocolVersion.V2,
    },
    structuredClone(defaultConfig),
    structuredClone(defaultDeviceConfig),
  );
  Object.assign(device.attributes, attributes);
  const sent = [];
  device.build_send = async (message) => {
    sent.push(message);
    await new Promise((resolve) => setImmediate(resolve));
  };
  const accessory = new hap.Accessory('Test AC', hap.uuid.generate('test-ac'));
  accessory.context = {};
  const ac = new AirConditionerAccessory(platform, accessory, device, structuredClone(defaultDeviceConfig));
  return { ac, device, sent };
}

// A Home app scene that turns the AC off also stores its mode and fan speed,
// and HomeKit invokes every handler in the same tick, in no fixed order.
const offScene = (ac) => [() => ac.setActive(Active.INACTIVE), () => ac.setTargetState(TargetHeaterCoolerState.COOL), () => ac.setRotationSpeed(100)];

const pickCoolInHomeApp = (ac) => [() => ac.setActive(Active.ACTIVE), () => ac.setTargetState(TargetHeaterCoolerState.COOL)];

async function runScene(setters, order) {
  await Promise.all((order === 'reversed' ? setters.reverse() : setters).map((set) => set()));
}

for (const order of ['in order', 'reversed']) {
  test(`an off scene never turns an idle AC on (${order})`, async () => {
    const { ac, device, sent } = createAccessory({ POWER: false, MODE: ACMode.COOLING });
    await runScene(offScene(ac), order);
    assert.equal(device.attributes.POWER, false);
    assert.equal(
      sent.some((message) => message.power === true),
      false,
    );
  });

  test(`an off scene leaves a running AC off (${order})`, async () => {
    const { ac, device, sent } = createAccessory({ POWER: true, MODE: ACMode.COOLING });
    await runScene(offScene(ac), order);
    assert.equal(device.attributes.POWER, false);
    assert.equal(sent.at(-1).power, false);
  });

  test(`picking a mode in the Home app still turns the AC on (${order})`, async () => {
    const { ac, device, sent } = createAccessory({ POWER: false, MODE: ACMode.AUTO });
    await runScene(pickCoolInHomeApp(ac), order);
    assert.equal(device.attributes.POWER, true);
    assert.equal(sent.at(-1).power, true);
    assert.equal(sent.at(-1).mode, ACMode.COOLING);
  });
}
