"""NEON Visual: independent declarative tile contracts and rendering."""
__version__ = '0.1.4'
API_VERSION = 1
SCHEMA_VERSION = 1


def version_info():
    """Return metadata for the Visual package loaded by the consumer."""
    return {
        'visual_version': __version__,
        'visual_api': API_VERSION,
        'visual_schema_version': SCHEMA_VERSION,
    }
