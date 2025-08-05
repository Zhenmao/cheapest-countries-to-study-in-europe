import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7/+esm";

////////////////////////////////////////////////////////////
//// Data //////////////////////////////////////////////////
////////////////////////////////////////////////////////////
Promise.all([
  d3.csv("data.csv", d3.autoType),
  d3.json("eu-countries.geo.json"),
]).then(([data, geo]) => {
  const nameKey = "Country";
  const totalKey = "Total yearly living costs and fees";
  data.sort((a, b) => d3.descending(a[totalKey], b[totalKey]));
  data.forEach((d, i) => (d.rank = i + 1));
  const valueKeys = ["Yearly living costs", "Yearly tuition fees"];
  const series = d3.stack().keys(valueKeys)(data);
  const dataByName = d3.index(data, (d) => d[nameKey]);

  const names = [...dataByName.keys()];
  const maxTotal = d3.max(series, (d) => d3.max(d, (d) => d[1]));

  ////////////////////////////////////////////////////////////
  //// Setup /////////////////////////////////////////////////
  ////////////////////////////////////////////////////////////
  let layout;
  const layoutThreshold = 800;

  const barSize = 24;

  const settings = {
    wide: {
      width: 1024,
      get height() {
        return this.width;
      },
      innerRadius: 240,
      outerRadius: 574,
      cx: 0.45,
      cy: 0.565,
      get x() {
        return d3
          .scaleLinear()
          .domain([0, maxTotal])
          .range([this.innerRadius, this.outerRadius]);
      }, // a radial x scale
      y: d3
        .scaleBand()
        .domain(names)
        .range([-90, 270])
        .paddingInner(0.1)
        .paddingOuter(0.05)
        .align(0), // an angular y-scale
    },
    narrow: {
      width: 512,
      get mapRadius() {
        return this.width / 2;
      },
      get marginTop() {
        return this.mapRadius * 2 + 16;
      },
      marginRight: 4,
      marginBottom: barSize / 2 + 4,
      marginLeft: 4,
      rowHeight: barSize + 48,
      get height() {
        return this.rowHeight * (names.length - 1);
      },
      get x() {
        return d3
          .scaleLinear()
          .domain([0, maxTotal])
          .range([this.marginLeft, this.width - this.marginRight]);
      }, // a horizontal x scale
      get y() {
        return d3
          .scalePoint()
          .domain(names)
          .range([this.marginTop, this.height - this.marginBottom]);
      }, // a vertical y scale
    },
  };

  const color = d3
    .scaleOrdinal()
    .domain(valueKeys)
    .range(["var(--color-primary-dark)", "var(--color-primary-light)"]);

  // Geo
  // https://observablehq.com/@toja/five-map-projections-for-europe#lambertAzimuthalEqualArea
  const projection = d3
    .geoAzimuthalEqualArea()
    .rotate([-20.0, -52.0])
    .translate([90, 0])
    .scale(750)
    .precision(0.1);
  const path = d3.geoPath(projection);

  const formatValue = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 0,
  }).format;

  ////////////////////////////////////////////////////////////
  //// Dimension Independent /////////////////////////////////
  ////////////////////////////////////////////////////////////
  const container = d3.select("#vis");

  const svg = container.append("svg");

  // Series bars
  const seriesG = svg
    .append("g")
    .selectChildren()
    .data(series)
    .join("g")
    .attr("fill", (d) => color(d.key));

  const barG = seriesG
    .selectChildren()
    .data((D) => D.map((d) => ((d.key = D.key), d)))
    .join("g")
    .attr("class", "bar");

  barG
    .append("rect")
    .attr("y", -barSize / 2)
    .attr("height", barSize);

  barG
    .append("text")
    .attr("class", "bar__value")
    .attr("dy", "0.32em")
    .text((d) => formatValue(d.data[d.key]));

  barG
    .append("text")
    .attr("class", "bar__name")
    .attr("font-weight", "var(--font-weight-heading)")
    .style("text-transform", "uppercase")
    .attr("fill", "currentColor")
    .text((d) => `${d.data.rank}. ${d.data[nameKey]}`);

  seriesG
    .append("text")
    .attr("class", "series__key")
    .attr("font-weight", "var(--font-weight-heading)")
    .attr("text-anchor", "end")
    .text((d) => d.key);

  // Map
  const clipCircle = svg
    .append("defs")
    .append("clipPath")
    .attr("id", "mapClip")
    .append("circle");

  const mapG = svg.append("g").attr("clip-path", "url(#mapClip)");

  const countryPath = mapG
    .selectChildren()
    .data(geo.features)
    .join("path")
    .attr("stroke", "var(--color-background)")
    .attr("fill", (d) => {
      const name = d.properties.sovereignt;
      return dataByName.has(name) ? "var(--color-map)" : "var(--color-no-data)";
    })
    .attr("d", path);

  const countryRankG = mapG
    .append("g")
    .selectChildren()
    .data(
      geo.features.filter((d) => {
        const name = d.properties.sovereignt;
        return dataByName.has(name);
      })
    )
    .join("g")
    .attr("transform", (d) => {
      if (d.geometry.type === "MultiPolygon") {
        const polygons = d.geometry.coordinates
          .map((coordinates) => ({
            type: "Feature",
            geometry: {
              coordinates,
              type: "Polygon",
            },
          }))
          .sort((a, b) => d3.descending(path.area(a), path.area(b)));
        return `translate(${path.centroid(polygons[0])})`;
      } else {
        return `translate(${path.centroid(d)})`;
      }
    });
  countryRankG.append("circle").attr("fill", "var(--color-text)").attr("r", 10);
  countryRankG
    .append("text")
    .attr("fill", "var(--color-white)")
    .attr("dy", "0.32em")
    .attr("text-anchor", "middle")
    .text((d) => {
      const name = d.properties.sovereignt;
      return dataByName.get(name).rank;
    });

  ////////////////////////////////////////////////////////////
  //// Dimension Dependent ///////////////////////////////////
  ////////////////////////////////////////////////////////////

  new ResizeObserver((entries) =>
    entries.forEach((entry) => resized(entry.contentRect))
  ).observe(container.node());

  function resized(contentRect) {
    const newLayout = contentRect.width >= layoutThreshold ? "wide" : "narrow";
    if (layout === newLayout) return;
    layout = newLayout;
    layout === "wide"
      ? renderWideLayout(settings.wide)
      : renderNarrowLayout(settings.narrow);
  }

  ////////////////////////////////////////////////////////////
  //// Wide Layout ///////////////////////////////////////////
  ////////////////////////////////////////////////////////////
  function renderWideLayout(settings) {
    const { width, height, innerRadius, cx, cy, x, y } = settings;

    svg
      .attr("width", width)
      .attr("height", height)
      .attr("viewBox", [-width * cx, -height * cy, width, height]);

    // Series bars
    barG.attr("transform", (d) => `rotate(${y(d.data[nameKey])})`);

    barG
      .select("rect")
      .attr("x", (d) => x(d[0]))
      .attr("width", (d) => x(d[1]) - x(d[0]));

    barG.select(".bar__value").each(function (d) {
      const width = this.getBBox().width;
      const outside = x(d[1]) - x(d[0]) < width + 8;
      const flipped = y(d.data[nameKey]) > 90;

      const textAnchor = outside
        ? flipped
          ? "end"
          : "start"
        : flipped
        ? "start"
        : "end";
      const transX = outside ? x(d[1]) + 4 : x(d[1]) - 4;
      const rotate = flipped ? 180 : 0;
      const transform = `translate(${transX},0)rotate(${rotate})`;
      const fill = outside ? color(d.key) : "var(--color-white)";

      d3.select(this)
        .attr("text-anchor", textAnchor)
        .attr("transform", transform)
        .attr("fill", fill);
    });

    barG.select(".bar__name").each(function (d) {
      const flipped = y(d.data[nameKey]) > 90;

      const textAnchor = flipped ? "end" : "start";
      const transX = x(0);
      const transY = -barSize / 2 - 4;
      const rotate = flipped ? 180 : 0;
      const transform = `translate(${transX},${transY})rotate(${rotate})`;
      const dy = flipped ? "0.71em" : "0em";

      d3.select(this)
        .attr("text-anchor", textAnchor)
        .attr("transform", transform)
        .attr("dy", dy);
    });

    seriesG
      .select(".series__key")
      .attr("dy", "0.71em")
      .attr("x", -4 - barSize / 2)
      .attr("y", (d) => -x(d[0][1]) + 4);

    // Map
    clipCircle.attr("r", innerRadius - 4);

    mapG.attr("transform", null);
  }

  ////////////////////////////////////////////////////////////
  //// Narrow Layout /////////////////////////////////////////
  ////////////////////////////////////////////////////////////
  function renderNarrowLayout(settings) {
    const { marginTop, width, height, mapRadius, x, y } = settings;

    svg
      .attr("width", width)
      .attr("height", height)
      .attr("viewBox", [0, 0, width, height]);

    // Series bars
    barG.attr("transform", (d) => `translate(0,${y(d.data[nameKey])})`);

    barG
      .select("rect")
      .attr("x", (d) => x(d[0]))
      .attr("width", (d) => x(d[1]) - x(d[0]));

    barG.select(".bar__value").each(function (d) {
      const width = this.getBBox().width;
      const outside = x(d[1]) - x(d[0]) < width + 8;

      const textAnchor = outside ? "start" : "end";
      const transX = outside ? x(d[1]) + 4 : x(d[1]) - 4;
      const transform = `translate(${transX},0)`;
      const fill = outside ? color(d.key) : "var(--color-white)";

      d3.select(this)
        .attr("text-anchor", textAnchor)
        .attr("transform", transform)
        .attr("fill", fill);
    });

    barG.select(".bar__name").each(function (d) {
      const transX = x(0);
      const transY = -barSize / 2 - 4;
      const transform = `translate(${transX},${transY})`;

      d3.select(this)
        .attr("text-anchor", "start")
        .attr("transform", transform)
        .attr("dy", "0em");
    });

    seriesG
      .select(".series__key")
      .attr("dy", "0em")
      .attr("x", (d) => x(d[0][1]) - 4)
      .attr("y", marginTop - barSize / 2 - 4);

    // Map
    clipCircle.attr("r", mapRadius - 4);

    mapG.attr("transform", `translate(${mapRadius}, ${mapRadius})`);
  }
});
