Our own copies of the three libraries the apps load from cdnjs and jsdelivr. They are only used when those don't answer.
Without the first two the whole app stops: it is drawn, but no button or tab works.
Same versions as the script tags in index.html and coach/index.html. Change both together.

The script tags carry a fingerprint (integrity) of the exact file we expect. If an outside site ever serves anything else, the
browser refuses it and uses the copy here. When you change a version, work the fingerprint out again:
openssl dgst -sha384 -binary FILE | openssl base64 -A
Tests that swap in a pretend supabase-js must take the integrity attribute off the page first, or the real copy here loads instead.
