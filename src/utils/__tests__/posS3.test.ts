import { describe, expect, it } from 'vitest';
import { awsSigningKeyHex, posObjectKeyFromPublicUrl, posSignatureHex, presignPosGetUrl, sha256Hex } from '../posS3';

describe('posS3', () => {
    it('matches SHA-256 and the AWS SigV4 signing key', () => {
        expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
        expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
        expect(awsSigningKeyHex('wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', '20150830', 'us-east-1', 'iam')).toBe(
            'c4afb1cc5771d871763a393e44b703571b55cc28424d1a5e86da6ed3c154a4b9',
        );
    });

    it('presigns a path-style GET the same way AWS SigV4 does', () => {
        const secret = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
        const signature = posSignatureHex({
            method: 'GET',
            canonicalUri: '/pos-1204ab895f93ef0c/images/a.png',
            canonicalQuery:
                'X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAEXAMPLE%2F20130524%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=604800&X-Amz-SignedHeaders=host',
            headers: [['host', 's3.piflow.xyz:9443']],
            payloadHash: 'UNSIGNED-PAYLOAD',
            secret,
            amzDate: '20130524T000000Z',
        });
        expect(signature).toBe('cfb28323fb0ea5c6099586a35e8369356d7260ce0ee60e9dbc25cdd586a316a6');
        const url = presignPosGetUrl({
            endpoint: 'https://s3.piflow.xyz:9443',
            bucket: 'pos-1204ab895f93ef0c',
            objectKey: 'images/a.png',
            accessKeyId: 'AKIAEXAMPLE',
            accessKeySecret: secret,
            now: new Date('2013-05-24T00:00:00Z'),
        });
        expect(url.startsWith('https://s3.piflow.xyz:9443/pos-1204ab895f93ef0c/images/a.png?')).toBe(true);
        expect(url).toContain(`X-Amz-Signature=${signature}`);
        expect(url).toContain('X-Amz-Credential=AKIAEXAMPLE%2F20130524%2Fauto%2Fs3%2Faws4_request');
    });

    it('strips the bucket from a path-style URL so history delete hits the object', () => {
        const url = presignPosGetUrl({
            endpoint: 'https://s3.piflow.xyz:9443',
            bucket: 'pos-1204ab895f93ef0c',
            objectKey: 'canvas-materials/images/story.png',
            accessKeyId: 'AKIAEXAMPLE',
            accessKeySecret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
            now: new Date('2013-05-24T00:00:00Z'),
        });
        expect(posObjectKeyFromPublicUrl(url, 'pos-1204ab895f93ef0c')).toBe(
            'canvas-materials/images/story.png',
        );
        expect(posObjectKeyFromPublicUrl(url, 'pos-1204ab895f93ef0c')).not.toContain('X-Amz-');
    });
});
