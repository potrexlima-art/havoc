#!/usr/bin/env bash
set -e

APP_DIR="havoc_ios_shell"
rm -rf "$APP_DIR"
mkdir -p "$APP_DIR/Resources"

cat << 'MAKEFILE' > "$APP_DIR/Makefile"
TARGET := iphone:clang:10.3:9.0
ARCHS := armv7

include $(THEOS)/makefiles/common.mk

APPLICATION_NAME = Havoc
Havoc_FILES = main.m
Havoc_FRAMEWORKS = UIKit Foundation CoreGraphics
Havoc_CFLAGS = -fobjc-arc

include $(THEOS_MAKE_PATH)/application.mk

after-stage::
	mkdir -p $(THEOS_STAGING_DIR)/Payload
	mv $(THEOS_STAGING_DIR)/Applications/Havoc.app $(THEOS_STAGING_DIR)/Payload/Havoc.app
MAKEFILE

cat << 'CONTROL' > "$APP_DIR/control"
Package: com.brayan.havoc
Name: Havoc
Version: 1.0.0
Architecture: iphoneos-arm
Description: Terminal web nativo do Havoc para iPad 3 (iOS 9.3)
Maintainer: Brayan
Author: Brayan
Section: Utilities
CONTROL

cat << 'PLIST' > "$APP_DIR/Resources/Info.plist"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleExecutable</key>
	<string>Havoc</string>
	<key>CFBundleIdentifier</key>
	<string>com.brayan.havoc</string>
	<key>CFBundleName</key>
	<string>Havoc</string>
	<key>CFBundleDisplayName</key>
	<string>Havoc</string>
	<key>CFBundlePackageType</key>
	<string>APPL</string>
	<key>CFBundleShortVersionString</key>
	<string>1.0.0</string>
	<key>CFBundleVersion</key>
	<string>1</string>
	<key>LSRequiresIPhoneOS</key>
	<true/>
	<key>MinimumOSVersion</key>
	<string>9.0</string>
	<key>UIDeviceFamily</key>
	<array>
		<integer>1</integer>
		<integer>2</integer>
	</array>
	<key>UIRequiredDeviceCapabilities</key>
	<array>
		<string>armv7</string>
	</array>
	<key>UIStatusBarHidden</key>
	<false/>
	<key>UISupportedInterfaceOrientations~ipad</key>
	<array>
		<string>UIInterfaceOrientationPortrait</string>
		<string>UIInterfaceOrientationPortraitUpsideDown</string>
		<string>UIInterfaceOrientationLandscapeLeft</string>
		<string>UIInterfaceOrientationLandscapeRight</string>
	</array>
	<key>NSAppTransportSecurity</key>
	<dict>
		<key>NSAllowsArbitraryLoads</key>
		<true/>
	</dict>
</dict>
</plist>
PLIST

cat << 'OBJC' > "$APP_DIR/main.m"
#import <UIKit/UIKit.h>

static NSString * const kHavocServerURLKey = @"havoc_server_url";
static NSString * const kDefaultServerURL  = @"http://192.168.43.1:8080";

@interface ViewController : UIViewController <UIWebViewDelegate>
@property (strong, nonatomic) UIWebView *webView;
@property (strong, nonatomic) UIView *topBar;
@property (strong, nonatomic) UILabel *statusLabel;
@property (strong, nonatomic) UIActivityIndicatorView *spinner;
@end

@implementation ViewController

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor colorWithRed:0.08 green:0.09 blue:0.11 alpha:1.0];
    [self setupTopBar];
    [self setupWebView];
    [self loadSavedURL];
}

- (void)setupTopBar {
    CGFloat barHeight = 36.0;
    CGFloat statusOffset = 20.0;
    self.topBar = [[UIView alloc] initWithFrame:CGRectMake(0, statusOffset, self.view.bounds.size.width, barHeight)];
    self.topBar.backgroundColor = [UIColor colorWithRed:0.11 green:0.13 blue:0.16 alpha:1.0];
    self.topBar.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleBottomMargin;

    self.statusLabel = [[UILabel alloc] initWithFrame:CGRectMake(12, 0, self.view.bounds.size.width - 210, barHeight)];
    self.statusLabel.textColor = [UIColor colorWithWhite:0.85 alpha:1.0];
    self.statusLabel.font = [UIFont systemFontOfSize:13.0 weight:UIFontWeightMedium];
    self.statusLabel.text = @"Havoc";
    self.statusLabel.autoresizingMask = UIViewAutoresizingFlexibleWidth;
    [self.topBar addSubview:self.statusLabel];

    self.spinner = [[UIActivityIndicatorView alloc] initWithActivityIndicatorStyle:UIActivityIndicatorViewStyleWhite];
    self.spinner.frame = CGRectMake(self.view.bounds.size.width - 190, 8, 20, 20);
    self.spinner.hidesWhenStopped = YES;
    self.spinner.autoresizingMask = UIViewAutoresizingFlexibleLeftMargin;
    [self.topBar addSubview:self.spinner];

    UIButton *ipButton = [UIButton buttonWithType:UIButtonTypeSystem];
    ipButton.frame = CGRectMake(self.view.bounds.size.width - 160, 0, 76, barHeight);
    [ipButton setTitle:@"Servidor" forState:UIControlStateNormal];
    [ipButton setTitleColor:[UIColor colorWithRed:0.35 green:0.75 blue:1.0 alpha:1.0] forState:UIControlStateNormal];
    ipButton.titleLabel.font = [UIFont systemFontOfSize:13.0 weight:UIFontWeightSemibold];
    ipButton.autoresizingMask = UIViewAutoresizingFlexibleLeftMargin;
    [ipButton addTarget:self action:@selector(promptServerURL) forControlEvents:UIControlEventTouchUpInside];
    [self.topBar addSubview:ipButton];

    UIButton *reloadButton = [UIButton buttonWithType:UIButtonTypeSystem];
    reloadButton.frame = CGRectMake(self.view.bounds.size.width - 80, 0, 72, barHeight);
    [reloadButton setTitle:@"Recarregar" forState:UIControlStateNormal];
    [reloadButton setTitleColor:[UIColor colorWithWhite:0.9 alpha:1.0] forState:UIControlStateNormal];
    reloadButton.titleLabel.font = [UIFont systemFontOfSize:13.0 weight:UIFontWeightSemibold];
    reloadButton.autoresizingMask = UIViewAutoresizingFlexibleLeftMargin;
    [reloadButton addTarget:self action:@selector(reloadPage) forControlEvents:UIControlEventTouchUpInside];
    [self.topBar addSubview:reloadButton];

    [self.view addSubview:self.topBar];
}

- (void)setupWebView {
    CGFloat topY = 56.0;
    CGRect webFrame = CGRectMake(0, topY, self.view.bounds.size.width, self.view.bounds.size.height - topY);
    self.webView = [[UIWebView alloc] initWithFrame:webFrame];
    self.webView.delegate = self;
    self.webView.scalesPageToFit = YES;
    self.webView.backgroundColor = [UIColor whiteColor];
    self.webView.scrollView.bounces = NO;
    self.webView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    [self.view addSubview:self.webView];
}

- (NSString *)currentServerURL {
    NSString *saved = [[NSUserDefaults standardUserDefaults] stringForKey:kHavocServerURLKey];
    return saved.length > 0 ? saved : kDefaultServerURL;
}

- (void)loadSavedURL {
    NSString *urlString = [self currentServerURL];
    NSURL *url = [NSURL URLWithString:urlString];
    if (!url) {
        self.statusLabel.text = @"URL inválida — toque em Servidor";
        return;
    }
    self.statusLabel.text = urlString;
    NSURLRequest *request = [NSURLRequest requestWithURL:url
                                             cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                         timeoutInterval:15.0];
    [self.webView loadRequest:request];
}

- (void)reloadPage {
    [self loadSavedURL];
}

- (void)promptServerURL {
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:@"Servidor Havoc"
                                                                   message:@"Digite o endereço do Havoc no Wi-Fi ou Hotspot (ex.: http://192.168.43.1:8080)"
                                                            preferredStyle:UIAlertControllerStyleAlert];

    [alert addTextFieldWithConfigurationHandler:^(UITextField *textField) {
        textField.text = [self currentServerURL];
        textField.keyboardType = UIKeyboardTypeURL;
        textField.autocorrectionType = UITextAutocorrectionTypeNo;
        textField.autocapitalizationType = UITextAutocapitalizationTypeNone;
        textField.clearButtonMode = UITextFieldViewModeWhileEditing;
    }];

    [alert addAction:[UIAlertAction actionWithTitle:@"Cancelar" style:UIAlertActionStyleCancel handler:nil]];
    [alert addAction:[UIAlertAction actionWithTitle:@"Conectar" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
        NSString *input = [alert.textFields.firstObject.text stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
        if (input.length == 0) return;
        if (![input hasPrefix:@"http://"] && ![input hasPrefix:@"https://"]) {
            input = [@"http://" stringByAppendingString:input];
        }
        [[NSUserDefaults standardUserDefaults] setObject:input forKey:kHavocServerURLKey];
        [[NSUserDefaults standardUserDefaults] synchronize];
        [self loadSavedURL];
    }]];

    [self presentViewController:alert animated:YES completion:nil];
}

- (void)webViewDidStartLoad:(UIWebView *)webView {
    [self.spinner startAnimating];
}

- (void)webViewDidFinishLoad:(UIWebView *)webView {
    [self.spinner stopAnimating];
    NSString *title = [webView stringByEvaluatingJavaScriptFromString:@"document.title"];
    self.statusLabel.text = title.length > 0
        ? [NSString stringWithFormat:@"%@ • %@", title, [self currentServerURL]]
        : [self currentServerURL];
}

- (void)webView:(UIWebView *)webView didFailLoadWithError:(NSError *)error {
    [self.spinner stopAnimating];
    if (error.code == NSURLErrorCancelled) return;
    self.statusLabel.text = @"Sem conexão com o servidor Havoc";
    NSString *html = [NSString stringWithFormat:
        @"<html><body style='font-family:Helvetica;background:#14171c;color:#e5e7eb;padding:32px;'>"
        @"<h2>Não foi possível conectar ao Havoc</h2>"
        @"<p>Endereço tentado: <b>%@</b></p>"
        @"<p>Erro: %@</p>"
        @"<p>1. Confirme se o Havoc principal está aberto e com a ponte HTTP ativa na porta 8080.<br>"
        @"2. Confirme se o iPad e o celular/PC estão na mesma rede.<br>"
        @"3. Toque em <b>Servidor</b> no topo para ajustar o IP.</p>"
        @"</body></html>",
        [self currentServerURL],
        error.localizedDescription
    ];
    [webView loadHTMLString:html baseURL:nil];
}

- (UIStatusBarStyle)preferredStatusBarStyle {
    return UIStatusBarStyleLightContent;
}

@end

@interface AppDelegate : UIResponder <UIApplicationDelegate>
@property (strong, nonatomic) UIWindow *window;
@end

@implementation AppDelegate

- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)launchOptions {
    self.window = [[UIWindow alloc] initWithFrame:[[UIScreen mainScreen] bounds]];
    self.window.backgroundColor = [UIColor blackColor];
    self.window.rootViewController = [[ViewController alloc] init];
    [self.window makeKeyAndVisible];
    return YES;
}

@end

int main(int argc, char * argv[]) {
    @autoreleasepool {
        return UIApplicationMain(argc, argv, nil, NSStringFromClass([AppDelegate class]));
    }
}
OBJC

cd "$APP_DIR"
make clean package
cd .theos/_
zip -r "../../../Havoc.ipa" Payload
cd ../../..
echo "Pronto: $(pwd)/Havoc.ipa"
