using Avalonia;
using Avalonia.Data;
using Avalonia.Markup.Xaml.MarkupExtensions;
using Avalonia.Styling;
using L2Toolkit.Settings;

namespace L2Toolkit.Utilities;

/// <summary>
/// App color theme: Grafite (default), Dark or Light; the choice persists in the settings file.
/// Colors live in Themes/Colors.axaml as Theme* brushes for every variant.
/// </summary>
public static class AppTheme
{
    private const string SettingKey = "app_theme";
    // Records that Grafite became the default; until it is set, the next start switches the saved theme to Grafite once.
    private const string DefaultMarkerKey = "app_theme_default";
    private const string DarkId = "dark";
    private const string LightId = "light";
    private const string GrafiteId = "grafite";

    /// <summary>Graphite palette of the Phoenix apps; Fluent controls fall back to their Dark resources.</summary>
    public static readonly ThemeVariant Grafite = new("Grafite", ThemeVariant.Dark);

    public static ThemeVariant Saved => FromId(AppDatabase.GetInstance().GetValue(SettingKey, GrafiteId));

    /// <summary>
    /// Applies the saved theme. The first start of a version with Grafite as the default moves every profile
    /// to Grafite once (including ones that had saved Dark or Light); later choices are kept.
    /// </summary>
    public static void ApplySaved()
    {
        var db = AppDatabase.GetInstance();
        if (db.GetValue(DefaultMarkerKey) != GrafiteId)
        {
            db.UpdateValue(SettingKey, GrafiteId);
            db.UpdateValue(DefaultMarkerKey, GrafiteId);
        }
        Application.Current!.RequestedThemeVariant = Saved;
    }

    public static void Set(ThemeVariant variant)
    {
        Application.Current!.RequestedThemeVariant = variant;
        AppDatabase.GetInstance().UpdateValue(SettingKey, Id(variant));
    }

    /// <summary>Stable id of a variant, as saved in the settings file and used as the selector item Tag.</summary>
    public static string Id(ThemeVariant variant) =>
        variant == ThemeVariant.Light ? LightId : variant == Grafite ? GrafiteId : DarkId;

    /// <summary>Variant for a saved id; a missing or unknown id is Grafite.</summary>
    public static ThemeVariant FromId(string? id) => id switch
    {
        DarkId => ThemeVariant.Dark,
        LightId => ThemeVariant.Light,
        _ => Grafite
    };

    /// <summary>
    /// Binding to a Theme* brush that follows theme changes, for controls built in code:
    /// <c>new Border { [!Border.BackgroundProperty] = AppTheme.Brush("ThemeSurfaceCard") }</c>.
    /// </summary>
    public static IBinding Brush(string key) => new DynamicResourceExtension(key);
}
