# The chart routes a private GET to the service's Deployment. The kubelet
# checks the path after Traefik strips the route prefix.
$route.method == "GET" and $route.expect == [200] and $route.location == "" and
any(.items[];
    .metadata.name == $route.service and
    any(.spec.template.spec.containers[];
        .readinessProbe.httpGet.path as $path |
        $path != null and ($route.prefix + $path) == $route.path))
