// Puts the newest screenshot (created in the last 15s) on the clipboard as an image.
#import <AppKit/AppKit.h>
int main(void) {
    @autoreleasepool {
        NSDate *started = [NSDate date];
        [NSThread sleepForTimeInterval:0.2];
        NSString *dir = [NSHomeDirectory() stringByAppendingPathComponent:@"Documents/Screenshots"];
        // Names carry the date, so sort by name and only stat the last few. Reading the date of
        // every file in this iCloud folder (thousands) took 17-34s on a busy Mac.
        NSArray *names = [[[NSFileManager defaultManager] contentsOfDirectoryAtPath:dir error:nil]
            sortedArrayUsingSelector:@selector(compare:)];
        NSString *best = nil; NSDate *newest = nil; int checked = 0;
        for (NSString *n in names.reverseObjectEnumerator) {
            if (![n hasPrefix:@"Screenshot 2"] || ![n hasSuffix:@".png"]) continue;
            NSString *p = [dir stringByAppendingPathComponent:n];
            NSDate *m = [[[NSFileManager defaultManager] attributesOfItemAtPath:p error:nil] fileModificationDate];
            if (m && (!newest || [m compare:newest] == NSOrderedDescending)) { newest = m; best = p; }
            if (++checked == 5) break;
        }
        // Compare with the start time, so a slow run never makes a new screenshot look old.
        if (!best || [started timeIntervalSinceDate:newest] > 15) return 0;
        NSData *png = [NSData dataWithContentsOfFile:best];
        if (!png) return 0;
        NSPasteboard *pb = [NSPasteboard generalPasteboard];
        [pb clearContents];
        [pb setData:png forType:NSPasteboardTypePNG];
    }
    return 0;
}
