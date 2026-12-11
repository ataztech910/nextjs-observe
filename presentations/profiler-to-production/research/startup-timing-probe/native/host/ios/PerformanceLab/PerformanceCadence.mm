#import <React/RCTBridgeModule.h>
#import <React/RCTReloadCommand.h>
#import <React/RCTInvalidating.h>
#import <QuartzCore/QuartzCore.h>
#import <UIKit/UIKit.h>
#import <os/signpost.h>

// Laboratory only: this state is deliberately shared across React Native instance reloads.
static NSUInteger startupAttempts = 0;
static NSDictionary *acceptedStartup = nil;

static os_log_t LabSystemLog(void) {
  static os_log_t log; static dispatch_once_t once;
  dispatch_once(&once, ^{ log = os_log_create("dev.observability.performancelab", OS_LOG_CATEGORY_POINTS_OF_INTEREST); });
  return log;
}

// App-local diagnostic source. Callback cadence is not compositor presentation or hitch evidence.
@interface PerformanceCadence : NSObject <RCTBridgeModule, RCTInvalidating>
@property(nonatomic, strong) CADisplayLink *link;
@property(nonatomic, strong) NSMutableArray *samples;
@property(nonatomic, copy) NSString *session;
@property(nonatomic, copy) NSString *reason;
@property(nonatomic) NSUInteger dropped;
@property(nonatomic) NSUInteger generation;
@property(nonatomic) double deadlineMs;
@property(nonatomic) double stoppedAtMs;
@property(nonatomic) BOOL systemTracing;
@property(nonatomic) BOOL workMarkerOpen;
@property(nonatomic) os_signpost_id_t traceID;
@end

@implementation PerformanceCadence
RCT_EXPORT_MODULE(PerformanceCadence)
+ (BOOL)requiresMainQueueSetup { return YES; }
RCT_REMAP_METHOD(claimStartup, claimStartup:(NSString *)runtimeId elapsedMs:(double)elapsedMs resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  startupAttempts += 1;
  BOOL accepted = acceptedStartup == nil;
  if (accepted) acceptedStartup = @{ @"runtimeId": runtimeId, @"elapsedMs": @(elapsedMs) };
  resolve(@{ @"accepted": @(accepted), @"attempts": @(startupAttempts), @"acceptedCount": @1, @"stored": acceptedStartup });
}
RCT_EXPORT_METHOD(reloadProbe) { dispatch_async(dispatch_get_main_queue(), ^{ RCTTriggerReloadCommandListeners(@"Startup measurement research"); }); }
- (dispatch_queue_t)methodQueue { return dispatch_get_main_queue(); }

- (void)endCapture:(NSString *)reason {
  if (self.systemTracing && self.link) {
    if (self.workMarkerOpen) os_signpost_interval_end(LabSystemLog(), self.traceID, "JSWorkBoundary", "run=%{public}@ interrupted=%{public}@", self.session, reason);
    os_signpost_interval_end(LabSystemLog(), self.traceID, "CadenceWindow", "run=%{public}@ reason=%{public}@ count=%lu dropped=%lu", self.session, reason, (unsigned long)self.samples.count, (unsigned long)self.dropped);
  }
  self.workMarkerOpen = NO;
  [self.link invalidate]; self.link = nil;
  [[NSNotificationCenter defaultCenter] removeObserver:self];
  self.reason = reason;
  self.stoppedAtMs = CACurrentMediaTime() * 1000.0;
}
- (void)background:(NSNotification *)notification { [self endCapture:@"background"]; }
- (void)tick:(CADisplayLink *)sender {
  double now = CACurrentMediaTime() * 1000.0;
  if (now >= self.deadlineMs) { [self endCapture:@"expired"]; return; }
  // No JS dispatch or export on this path; bound storage independently of a stalled JS thread.
  if (self.samples.count >= 1024) { self.dropped++; return; }
  if (self.systemTracing) os_signpost_event_emit(LabSystemLog(), self.traceID, "NativeCallback", "run=%{public}@ index=%lu native_ms=%.6f", self.session, (unsigned long)self.samples.count, now);
  [self.samples addObject:@{ @"callbackMs": @(now),
    @"displayTimestampMs": @(sender.timestamp * 1000.0), @"targetTimestampMs": @(sender.targetTimestamp * 1000.0) }];
}
RCT_REMAP_METHOD(ping, pingWithResolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  double before = CACurrentMediaTime() * 1000.0;
  double epoch = [[NSDate date] timeIntervalSince1970] * 1000.0;
  double after = CACurrentMediaTime() * 1000.0;
  resolve(@{ @"nativeMs": @(before), @"nativeAfterMs": @(after), @"epochMs": @(epoch) });
}
RCT_REMAP_METHOD(start, startSession:(NSString *)session resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  if (self.link) { reject(@"active", @"Cadence capture already active", nil); return; }
  if ([UIApplication sharedApplication].applicationState != UIApplicationStateActive) { reject(@"foreground", @"Cadence requires active app", nil); return; }
  self.session = session; self.samples = [NSMutableArray array]; self.dropped = 0; self.reason = @"active";
  self.systemTracing = [[[NSProcessInfo processInfo] environment][@"PERFORMANCE_SYSTEM_TRACE"] isEqualToString:@"1"];
  self.workMarkerOpen = NO;
  if (self.systemTracing) {
    self.traceID = os_signpost_id_generate(LabSystemLog());
    os_signpost_interval_begin(LabSystemLog(), self.traceID, "CadenceWindow", "run=%{public}@", session);
  }
  self.deadlineMs = CACurrentMediaTime() * 1000.0 + 8000.0;
  NSUInteger generation = ++self.generation;
  [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(background:) name:UIApplicationWillResignActiveNotification object:nil];
  self.link = [CADisplayLink displayLinkWithTarget:self selector:@selector(tick:)];
  [self.link addToRunLoop:[NSRunLoop mainRunLoop] forMode:NSRunLoopCommonModes];
  __weak PerformanceCadence *weakSelf = self;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 8 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
    PerformanceCadence *owner = weakSelf;
    if (owner && owner.generation == generation && owner.link) [owner endCapture:@"expired"];
  });
  resolve(@{ @"source": @"ios.cadisplaylink", @"limit": @1024, @"timeoutMs": @8000 });
}
RCT_REMAP_METHOD(stop, stopSession:(NSString *)session resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  if (![self.session isEqualToString:session]) { reject(@"session", @"Cadence session mismatch", nil); return; }
  if (self.link) [self endCapture:CACurrentMediaTime() * 1000.0 >= self.deadlineMs ? @"expired" : @"completed"];
  resolve(@{ @"schema": @"ios-cadence/v1", @"session": self.session, @"source": @"ios.cadisplaylink",
    @"clock": @"CACurrentMediaTime-ms", @"runLoop": @"main-common-modes", @"reason": self.reason,
    @"systemTracing": @(self.systemTracing), @"limit": @1024, @"deadlineMs": @(self.deadlineMs), @"stoppedAtMs": @(self.stoppedAtMs), @"dropped": @(self.dropped), @"samples": [self.samples copy], @"presentationValidated": @NO });
}
RCT_REMAP_METHOD(beginWorkMarker, beginWorkMarker:(NSString *)session resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  if (!self.link || ![self.session isEqualToString:session] || !self.systemTracing || self.workMarkerOpen) { reject(@"marker", @"No matching active system trace", nil); return; }
  self.workMarkerOpen = YES;
  os_signpost_interval_begin(LabSystemLog(), self.traceID, "JSWorkBoundary", "run=%{public}@", session);
  resolve(@{ @"nativeMs": @(CACurrentMediaTime() * 1000.0) });
}
RCT_REMAP_METHOD(endWorkMarker, endWorkMarker:(NSString *)session resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  if (!self.link || ![self.session isEqualToString:session] || !self.systemTracing || !self.workMarkerOpen) { reject(@"marker", @"No matching open work marker", nil); return; }
  os_signpost_interval_end(LabSystemLog(), self.traceID, "JSWorkBoundary", "run=%{public}@", session);
  self.workMarkerOpen = NO;
  resolve(@{ @"nativeMs": @(CACurrentMediaTime() * 1000.0) });
}
- (void)invalidate {
  // Module invalidation can arrive from a non-main queue.
  dispatch_async(dispatch_get_main_queue(), ^{ [self endCapture:@"module-invalidated"]; });
}
@end
