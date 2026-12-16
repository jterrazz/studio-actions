(.items | length > 0) and all(.items[];
    (.spec.replicas // 1) as $wanted |
    $wanted > 0 and
    .metadata.generation != null and .status.observedGeneration == .metadata.generation and
    .status.updatedReplicas == $wanted and .status.readyReplicas == $wanted and
    .status.availableReplicas == $wanted and .status.replicas == $wanted and
    (.spec.template.spec.containers | length > 0 and all(.[]; .image == $image)))
