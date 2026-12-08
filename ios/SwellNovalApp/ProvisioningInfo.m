#import "ProvisioningInfo.h"
#import <Foundation/Foundation.h>

// 读取 iOS 应用包内 embedded.mobileprovision 的真实过期时间，
// 用于在免费个人签名即将到期前提醒用户重新安装续签。
@implementation ProvisioningInfo

RCT_EXPORT_MODULE();

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

RCT_EXPORT_METHOD(getProvisioningInfo:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    NSURL *url = [[NSBundle mainBundle] URLForResource:@"embedded" withExtension:@"mobileprovision"];
    if (!url) {
      resolve([NSNull null]);
      return;
    }

    NSError *readError = nil;
    NSData *rawData = [NSData dataWithContentsOfURL:url options:NSDataReadingMappedIfSafe error:&readError];
    if (!rawData || readError) {
      resolve([NSNull null]);
      return;
    }

    NSData *startTag = [@"<plist" dataUsingEncoding:NSUTF8StringEncoding];
    NSData *endTag = [@"</plist>" dataUsingEncoding:NSUTF8StringEncoding];
    NSRange startRange = [rawData rangeOfData:startTag options:0 range:NSMakeRange(0, rawData.length)];
    if (startRange.location == NSNotFound) {
      resolve([NSNull null]);
      return;
    }

    NSRange searchEndRange = NSMakeRange(startRange.location, rawData.length - startRange.location);
    NSRange endRange = [rawData rangeOfData:endTag options:0 range:searchEndRange];
    if (endRange.location == NSNotFound) {
      resolve([NSNull null]);
      return;
    }

    NSRange plistRange = NSMakeRange(startRange.location, NSMaxRange(endRange) - startRange.location);
    NSData *plistData = [rawData subdataWithRange:plistRange];

    NSError *parseError = nil;
    id parsed = [NSPropertyListSerialization propertyListWithData:plistData
                                                          options:NSPropertyListImmutable
                                                           format:nil
                                                            error:&parseError];
    if (![parsed isKindOfClass:[NSDictionary class]] || parseError) {
      resolve([NSNull null]);
      return;
    }

    NSDictionary *dict = (NSDictionary *)parsed;
    id expObj = dict[@"ExpirationDate"];
    if (![expObj isKindOfClass:[NSDate class]]) {
      resolve([NSNull null]);
      return;
    }

    NSDate *expirationDate = (NSDate *)expObj;
    double expirationTimestampMs = [expirationDate timeIntervalSince1970] * 1000.0;

    id creationObj = dict[@"CreationDate"];
    NSNumber *creationTimestampMs = nil;
    BOOL isWithinFreeDuration = NO;
    if ([creationObj isKindOfClass:[NSDate class]]) {
      NSDate *creationDate = (NSDate *)creationObj;
      creationTimestampMs = @([creationDate timeIntervalSince1970] * 1000.0);
      NSTimeInterval lifetimeSeconds = [expirationDate timeIntervalSinceDate:creationDate];
      // 免费个人签名描述文件有效期为 7 天（放宽至 8 天容差），付费开发者证书通常为 1 年。
      isWithinFreeDuration = (lifetimeSeconds > 0 && lifetimeSeconds <= 8.0 * 24.0 * 3600.0);
    }

    BOOL provisionsAllDevices = NO;
    id allDevicesObj = dict[@"ProvisionsAllDevices"];
    if ([allDevicesObj isKindOfClass:[NSNumber class]]) {
      provisionsAllDevices = [(NSNumber *)allDevicesObj boolValue];
    }

    BOOL hasProvisionedDevices = [dict[@"ProvisionedDevices"] isKindOfClass:[NSArray class]];
    BOOL isFreeProvisioning = !provisionsAllDevices && hasProvisionedDevices && isWithinFreeDuration;

    resolve(@{
      @"expirationTimestampMs": @(expirationTimestampMs),
      @"creationTimestampMs": creationTimestampMs ?: [NSNull null],
      @"isFreeProvisioning": @(isFreeProvisioning),
    });
  });
}

@end
