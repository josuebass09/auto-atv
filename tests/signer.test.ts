import forge from 'node-forge';
import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { DOMParser } from '@xmldom/xmldom';
import { generarXML } from '../src/xml-generator.js';
import { loadConfig } from '../src/config.js';
import { firmarXML } from '../src/signer.js';

const DSIG = 'http://www.w3.org/2000/09/xmldsig#';
const XADES = 'http://uri.etsi.org/01903/v1.3.2#';
const PASSWORD = 'test-only';

// Throwaway self-signed certificate: the test signs and verifies, nothing is sent to Hacienda.
function writeTestP12(dir: string): string {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  const attrs = [{ name: 'commonName', value: 'auto-atv test' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], PASSWORD, { algorithm: '3des' });
  const path = join(dir, 'test.p12');
  writeFileSync(path, Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary'));
  return path;
}

async function verify(xml: string): Promise<boolean> {
  const { SignedXml } = await import('xadesjs');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const signatureNode = doc.getElementsByTagNameNS(DSIG, 'Signature')[0];
  const signed = new SignedXml(doc as unknown as ConstructorParameters<typeof SignedXml>[0]);
  signed.LoadXml(signatureNode as unknown as Parameters<typeof signed.LoadXml>[0]);
  return signed.Verify();
}

describe('Firma XAdES-EPES', () => {
  let dir: string;
  let xmlFirmado: string;
  let xmlBase64: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'auto-atv-signer-'));
    const p12Path = writeTestP12(dir);
    const { xmlString } = generarXML(loadConfig('config/factura.config.example.json'), { tipoCambio: 465.15, consecutivo: 7 });
    ({ xmlFirmado, xmlBase64 } = await firmarXML(xmlString, p12Path, PASSWORD));
  }, 60_000);

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('agrega una sola firma al final del comprobante', () => {
    const doc = new DOMParser().parseFromString(xmlFirmado, 'application/xml');
    const signatures = doc.getElementsByTagNameNS(DSIG, 'Signature');
    expect(signatures.length).toBe(1);
    expect((signatures[0].parentNode as unknown as { tagName: string }).tagName).toBe('FacturaElectronica');
  });

  it('incluye la política de firma de Hacienda y el certificado firmante (XAdES-EPES)', () => {
    const doc = new DOMParser().parseFromString(xmlFirmado, 'application/xml');
    const policy = doc.getElementsByTagNameNS(XADES, 'SignaturePolicyIdentifier')[0];
    expect(policy?.textContent).toContain('atv.hacienda.go.cr');
    expect(doc.getElementsByTagNameNS(XADES, 'SigningCertificate').length).toBe(1);
    expect(doc.getElementsByTagNameNS(XADES, 'SigningTime').length).toBe(1);
  });

  it('produce una firma que se verifica con el certificado incluido', async () => {
    await expect(verify(xmlFirmado)).resolves.toBe(true);
  });

  it('la firma deja de verificarse si se altera el comprobante', async () => {
    const alterado = xmlFirmado.replace(/<TotalComprobante>[^<]+</, '<TotalComprobante>1.00000<');
    expect(alterado).not.toBe(xmlFirmado);
    // xadesjs rechaza con el digest que no coincide en lugar de devolver false.
    await expect(verify(alterado)).rejects.toMatchObject({ message: expect.stringMatching(/Invalid digest/) });
  });

  it('el base64 es exactamente el XML firmado', () => {
    expect(Buffer.from(xmlBase64, 'base64').toString('utf-8')).toBe(xmlFirmado);
  });
});
