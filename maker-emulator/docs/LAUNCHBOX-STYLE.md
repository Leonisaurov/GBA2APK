# LaunchBox mobile stylesheet

The public LaunchBox Games Database declares a mobile viewport and a Bootstrap
stylesheet on jsDelivr. Maker respects the viewport and serves that exact CSS
from its APK, rather than contacting the external CDN. Its URL is intercepted
only as a GET subresource, on the exact Bootstrap version and path. Other
third-party requests remain blocked. There is no Bootstrap JavaScript.

The unmodified [Bootstrap 5.3.9 CSS](https://github.com/twbs/bootstrap/blob/v5.3.9/dist/css/bootstrap.min.css)
is in `maker/src/main/assets/launchbox` alongside its MIT license. Its SHA-256
is `9caac977a0af0c2229abd397eee3345899c4020da2a1a0b711c1cc543fe3719d`.
It matches the public page's declared SRI hash. If the provider changes the
stylesheet, verify upstream bytes, the new SRI and mobile rendering before
updating the fixed asset and URL together. Never fall back to loading a remote
third-party stylesheet.
